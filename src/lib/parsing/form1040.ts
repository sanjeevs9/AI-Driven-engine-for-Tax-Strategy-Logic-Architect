/**
 * Form 1040 PDF parser.
 *
 * Strategy: regex-first, LLM-second.
 *   1. pdf-parse extracts text. Most modern 1040 PDFs are fillable forms with
 *      structured text we can match cheaply with regex.
 *   2. We map matches into a canonical `lineItems` shape.
 *   3. Anything we couldn't match is handed to the LLM with the *original*
 *      OCR text and the regex hints — the LLM either confirms or fills gaps.
 *      The LLM is constrained by `form1040ExtractionSchema` and forbidden from
 *      hallucinating values not present in the OCR.
 */
import pdfParse from 'pdf-parse';
import { form1040ExtractionPrompt } from '@/lib/ai/prompts';
import { form1040ExtractionSchema } from '@/lib/ai/schemas';
import { llmObject } from '@/lib/ai/gateway';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('parsing');

/* ---------------------------------------------------------------------- */
/* Canonical line catalog                                                 */
/* ---------------------------------------------------------------------- */

/**
 * The lines that drive the rule engine. Keys are stable codes used throughout
 * the system; the regex tries to match the printed label as it appears on the
 * IRS form. Pattern: capture the dollar amount on the same logical line.
 *
 * The post-2020 Form 1040 reshuffled line numbers; the patterns below target
 * the 2023+ layout but are tolerant of nearby formatting differences.
 */
export interface LineDef {
  code: string;
  label: string;
  pattern: RegExp;
}

// Money matcher: requires a $ prefix or parenthesized negative. Avoids accidentally
// capturing the period that follows label text like "Adjusted gross income.".
const MONEY = '(\\(\\$?[\\d,]+(?:\\.\\d+)?\\)|\\$[\\d,]+(?:\\.\\d+)?)';

// All patterns are anchored to start-of-line (^) with the `m` flag, so e.g.
// the "line 10" reference *inside* line 8's body never collides with line 10.
const re = (head: string, money = MONEY) => new RegExp(`^\\s*${head}[^\\n]*?${money}`, 'im');

export const LINE_DEFS: LineDef[] = [
  { code: '1040.line_1a', label: 'Total W-2 wages',                       pattern: re('1a\\b') },
  { code: '1040.line_2b', label: 'Taxable interest',                      pattern: re('2b\\b') },
  { code: '1040.line_3b', label: 'Ordinary dividends',                    pattern: re('3b\\b') },
  { code: '1040.line_4b', label: 'IRA distributions (taxable)',           pattern: re('4b\\b') },
  { code: '1040.line_5b', label: 'Pensions/annuities (taxable)',          pattern: re('5b\\b') },
  { code: '1040.line_7',  label: 'Capital gain or (loss)',                pattern: re('7\\b') },
  { code: '1040.line_8',  label: 'Other income (Schedule 1)',             pattern: re('8\\b') },
  { code: '1040.line_9',  label: 'Total income',                          pattern: re('9\\b[^\\n]*?Total income') },
  { code: '1040.line_10', label: 'Adjustments (Schedule 1, line 26)',     pattern: re('10\\b[^\\n]*?Adjustments') },
  { code: '1040.line_11', label: 'Adjusted gross income',                 pattern: re('11\\b[^\\n]*?Adjusted gross income') },
  { code: '1040.line_12', label: 'Standard or itemized deduction',        pattern: re('12\\b') },
  { code: '1040.line_15', label: 'Taxable income',                        pattern: re('15\\b[^\\n]*?Taxable income') },
  { code: '1040.line_16', label: 'Tax',                                   pattern: re('16\\b[^\\n]*?Tax') },
  { code: '1040.line_24', label: 'Total tax',                             pattern: re('24\\b[^\\n]*?Total tax') },
  { code: '1040.line_33', label: 'Total payments',                        pattern: re('33\\b[^\\n]*?Total payments') },
  { code: '1040.line_34', label: 'Overpayment',                           pattern: re('34\\b[^\\n]*?Overpayment') },
  { code: '1040.line_37', label: 'Amount you owe',                        pattern: re('37\\b[^\\n]*?Amount you owe') },
];

const FILING_STATUS_RE = {
  married_filing_jointly: /Married\s+filing\s+jointly/i,
  married_filing_separately: /Married\s+filing\s+separately/i,
  head_of_household: /Head\s+of\s+household/i,
  qualifying_surviving_spouse: /Qualifying\s+surviving\s+spouse/i,
  single: /\bSingle\b/i,
} as const;

const TAX_YEAR_RE = /\bForm\s+1040\b[^\n]*?(20\d{2})|U\.?S\.?\s+Individual\s+Income\s+Tax\s+Return\s+(20\d{2})/i;

/* ---------------------------------------------------------------------- */
/* Pure helpers                                                           */
/* ---------------------------------------------------------------------- */

function toNumber(raw: string | null): number | null {
  if (!raw) return null;
  const negative = /^\(.*\)$/.test(raw.trim());
  const cleaned = raw.replace(/[\$,()\s]/g, '');
  const n = Number(cleaned);
  if (!Number.isFinite(n)) return null;
  return negative ? -n : n;
}

export interface RegexExtraction {
  taxYear: number | null;
  filingStatus: keyof typeof FILING_STATUS_RE | null;
  lineItems: Array<{ code: string; label: string; rawValue: string | null; value: number | null }>;
  hits: number;
  hintsForLlm: Record<string, string | null>;
}

export function extractWithRegex(rawText: string): RegexExtraction {
  const compact = rawText.replace(/[ \t]+/g, ' ');
  const yearMatch = compact.match(TAX_YEAR_RE);
  const taxYear = yearMatch ? Number(yearMatch[1] ?? yearMatch[2]) : null;

  let filingStatus: keyof typeof FILING_STATUS_RE | null = null;
  for (const [k, re] of Object.entries(FILING_STATUS_RE)) {
    if (re.test(compact)) {
      filingStatus = k as keyof typeof FILING_STATUS_RE;
      break;
    }
  }

  const lineItems = LINE_DEFS.map((def) => {
    const m = compact.match(def.pattern);
    const raw = m?.[1] ?? null;
    return { code: def.code, label: def.label, rawValue: raw, value: toNumber(raw) };
  });

  const hits = lineItems.filter((l) => l.value != null).length;
  const hintsForLlm = Object.fromEntries(lineItems.map((l) => [l.code, l.rawValue]));

  return { taxYear, filingStatus, lineItems, hits, hintsForLlm };
}

/* ---------------------------------------------------------------------- */
/* Public API — used by /api/upload                                       */
/* ---------------------------------------------------------------------- */

export interface ParseResult {
  taxYear: number | null;
  filingStatus: keyof typeof FILING_STATUS_RE | null;
  lineItems: Array<{
    code: string;
    label: string;
    rawValue: string | null;
    value: number | null;
    confidence: number;
    source: 'regex' | 'llm';
  }>;
  rawText: string;
  parsingConfidence: number;
  parsingModel: string;
  needsReview: boolean;
}

export async function parseForm1040Pdf(buffer: Buffer): Promise<ParseResult> {
  log.info('pdf_parse_start', { bytes: buffer.length });
  const pdfTimer = log.timer('pdf_parse_done');
  const pdf = await pdfParse(buffer);
  const rawText = pdf.text;
  pdfTimer({ pages: pdf.numpages, textLen: rawText.length });

  const regex = extractWithRegex(rawText);
  log.info('regex_extract', {
    taxYear: regex.taxYear,
    filingStatus: regex.filingStatus,
    hits: regex.hits,
    misses: LINE_DEFS.length - regex.hits,
    headlinesPresent: {
      agi: regex.lineItems.find((l) => l.code === '1040.line_11')?.value != null,
      taxable: regex.lineItems.find((l) => l.code === '1040.line_15')?.value != null,
      tax: regex.lineItems.find((l) => l.code === '1040.line_24')?.value != null,
    },
  });

  for (const l of regex.lineItems) {
    if (l.value != null) {
      log.debug('regex_hit', { code: l.code, value: l.value });
    }
  }

  const headlineHit = ['1040.line_11', '1040.line_15', '1040.line_24'].every((code) =>
    regex.lineItems.find((l) => l.code === code && l.value != null),
  );

  if (headlineHit && regex.taxYear && regex.filingStatus) {
    const regexConfidence = +(regex.hits / LINE_DEFS.length).toFixed(3);
    log.info('regex_path_chosen', { confidence: regexConfidence, llmCalled: false });
    return {
      taxYear: regex.taxYear,
      filingStatus: regex.filingStatus,
      lineItems: regex.lineItems.map((l) => ({ ...l, confidence: 0.97, source: 'regex' as const })),
      rawText,
      parsingConfidence: Math.max(regexConfidence, 0.8),
      parsingModel: 'regex/v1',
      needsReview: false,
    };
  }

  log.info('llm_fallback_start', {
    reason: !headlineHit ? 'missing_headline_lines' : !regex.taxYear ? 'no_tax_year' : 'no_filing_status',
  });
  const llmTimer = log.timer('llm_fallback_done');
  const { system, prompt } = form1040ExtractionPrompt({
    rawText,
    regexHints: regex.hintsForLlm,
  });
  const { object, usage } = await llmObject({
    system,
    prompt,
    schema: form1040ExtractionSchema,
    modelKey: 'fast',
    temperature: 0,
  });
  llmTimer({ tokens: usage?.totalTokens ?? null, overallConfidence: object.overallConfidence });

  const merged = mergeRegexAndLlm(regex, object);
  log.info('parse_merged', {
    finalItems: merged.lineItems.length,
    needsMoreInfo: object.needsMoreInfo,
    missingFields: object.missingFields.length,
  });

  return {
    taxYear: merged.taxYear ?? regex.taxYear,
    filingStatus: merged.filingStatus ?? regex.filingStatus,
    lineItems: merged.lineItems,
    rawText,
    parsingConfidence: object.overallConfidence,
    parsingModel: `regex+llm/${process.env.MODEL_PARSING ?? 'openai/gpt-4o-mini'} (~${usage?.totalTokens ?? '?'} tok)`,
    needsReview: object.needsMoreInfo || object.overallConfidence < 0.75,
  };
}

function mergeRegexAndLlm(
  regex: RegexExtraction,
  llm: import('@/lib/ai/schemas').Form1040Extraction,
): {
  taxYear: number | null;
  filingStatus: keyof typeof FILING_STATUS_RE | null;
  lineItems: ParseResult['lineItems'];
} {
  const byCode = new Map<string, ParseResult['lineItems'][number]>();

  // Seed with regex hits first — they're cheaper and more deterministic.
  for (const l of regex.lineItems) {
    if (l.value != null) {
      byCode.set(l.code, { ...l, confidence: 0.97, source: 'regex' });
    }
  }

  // Fill remaining gaps from the LLM.
  for (const l of llm.lineItems) {
    if (!byCode.has(l.code)) {
      byCode.set(l.code, {
        code: l.code,
        label: l.label,
        rawValue: l.rawValue,
        value: l.value,
        confidence: l.confidence,
        source: 'llm',
      });
    }
  }

  const fs = llm.filingStatus as keyof typeof FILING_STATUS_RE | null;
  return {
    taxYear: llm.taxYear ?? regex.taxYear,
    filingStatus: fs ?? regex.filingStatus,
    lineItems: [...byCode.values()],
  };
}

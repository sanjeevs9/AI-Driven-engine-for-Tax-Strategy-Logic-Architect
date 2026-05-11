/**
 * System prompts.
 *
 * The platform is NOT a chatbot. The LLM has three narrow jobs:
 *   1) Extract structured line items from a 1040 (with a regex pre-pass).
 *   2) Narrate a deterministic rule result into plain English.
 *   3) Cite IRS sections retrieved by the RAG layer.
 *
 * Anti-hallucination rules baked in:
 *   - Never invent figures. Only use numbers that appear in the supplied context.
 *   - Only cite documents that were passed in via <context>. Citations missing
 *     from context must be returned as `"unverified"` so the rule engine can drop them.
 *   - When uncertain, return `confidence < 0.5` and ask for the missing input.
 */
export const ANTI_HALLUCINATION_PREAMBLE = `
You are a tax-strategy reasoning component, not a chatbot.

Hard constraints:
1. You will ONLY use numeric values explicitly provided in the user message
   or in <context>. You may not invent, estimate, or extrapolate dollar amounts.
2. You will ONLY cite IRS sources that appear inside <context citation="...">.
   If you cannot find a supporting source in <context>, return the citation
   value "unverified" and lower your confidence.
3. You will never produce filing advice that contradicts the deterministic
   <rule_result> provided to you. Your only job is to narrate it.
4. If required information is missing, set "needsMoreInfo" to true and list
   the missing fields. Do not guess.
5. All outputs MUST conform to the schema. Do not add prose outside the JSON.
`.trim();

/* ---------------------------------------------------------------------- */
/* 1040 extraction prompt                                                 */
/* ---------------------------------------------------------------------- */

export function form1040ExtractionPrompt(args: { rawText: string; regexHints: Record<string, string | null> }) {
  return {
    system: `
${ANTI_HALLUCINATION_PREAMBLE}

You extract line items from US Form 1040 OCR text. Use regex hints when present
and fall back to the OCR only if the hint is null. Output canonical line codes
(e.g. "1040.line_11" for AGI). Do not output any line you cannot find verbatim
in the OCR text.
`.trim(),
    prompt: `
<regex_hints>
${JSON.stringify(args.regexHints, null, 2)}
</regex_hints>

<ocr_text>
${args.rawText.slice(0, 18000)}
</ocr_text>
`.trim(),
  };
}

/* ---------------------------------------------------------------------- */
/* Recommendation narration prompt                                        */
/* ---------------------------------------------------------------------- */

export interface NarrationInput {
  strategy: { key: string; name: string; description: string };
  ruleResult: {
    status: string;
    estimatedSavings: number | null;
    eligibility: Record<string, unknown>;
    assumptions: Record<string, unknown>;
  };
  taxpayer: {
    filingStatus: string | null;
    agi: number | null;
    state: string | null;
    age: number | null;
    goals: string[];
  };
  citations: Array<{ id: string; key: string; section: string | null; excerpt: string }>;
}

export function narrationPrompt(input: NarrationInput) {
  const ctx = input.citations
    .map(
      (c) =>
        `<context citation="${c.key}${c.section ? ` §${c.section}` : ''}" id="${c.id}">${c.excerpt}</context>`,
    )
    .join('\n');

  return {
    system: `
${ANTI_HALLUCINATION_PREAMBLE}

You narrate a deterministic tax-strategy result into 2–4 short paragraphs the
taxpayer can act on. Always:
  - Echo the rule's eligibility status verbatim — never re-decide.
  - Reference at least one citation from <context> by id.
  - Surface concrete action steps as imperative bullets (≤7 words each).
  - Flag any deadlines that affect this calendar year.
`.trim(),
    prompt: `
<rule_result>
${JSON.stringify(input.ruleResult, null, 2)}
</rule_result>

<strategy>
${JSON.stringify(input.strategy, null, 2)}
</strategy>

<taxpayer>
${JSON.stringify(input.taxpayer, null, 2)}
</taxpayer>

${ctx}
`.trim(),
  };
}

/* ---------------------------------------------------------------------- */
/* Wealth Roadmap prompt — packages multiple recommendations into a plan  */
/* ---------------------------------------------------------------------- */

export interface RoadmapInput {
  taxpayerSummary: string;
  recommendations: Array<{
    name: string;
    status: string;
    estimatedSavings: number | null;
    priority: number;
    rationale: string;
  }>;
  horizonYears: number;
}

export function roadmapPrompt(input: RoadmapInput) {
  return {
    system: `
${ANTI_HALLUCINATION_PREAMBLE}

You compose a "Wealth Roadmap" — a chronological plan covering this tax year,
next tax year, and a ${input.horizonYears}-year outlook. Group recommendations
by quarter. Use ONLY the rationale text provided; do not invent new strategies.
`.trim(),
    prompt: `
<taxpayer_summary>${input.taxpayerSummary}</taxpayer_summary>
<recommendations>
${JSON.stringify(input.recommendations, null, 2)}
</recommendations>
`.trim(),
  };
}

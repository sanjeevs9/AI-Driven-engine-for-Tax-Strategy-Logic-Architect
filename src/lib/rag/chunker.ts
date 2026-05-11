/**
 * Section-aware chunker for IRS publications.
 *
 * IRS source documents have a strong hierarchical structure
 * (Sections, sub-sections, line-item explanations). We exploit that to keep
 * chunks small but never split mid-section, so citations stay anchored.
 */
export interface RawSection {
  /** Human-readable section anchor — e.g. "219(b)(5)" or "Pub 590-A Ch. 1". */
  section: string | null;
  heading: string | null;
  text: string;
}

export interface Chunk {
  section: string | null;
  heading: string | null;
  content: string;
  ordinal: number;
  tokens: number;
}

const SECTION_RE = /^\s*(?:§|Section|Sec\.)\s*([0-9A-Za-z()\-.]+)\s*[—–-]?\s*(.*)$/;
const HEADING_RE = /^(?:Chapter|Part|Appendix|Topic)\s+([A-Z0-9]+)\s*[.\-—]?\s*(.*)$/i;

/** Heuristic token counter (~4 chars per token in English prose). */
export const estimateTokens = (s: string) => Math.ceil(s.length / 4);

/** Split raw text into logical sections by matching heading regexes line-by-line. */
export function splitIntoSections(raw: string): RawSection[] {
  const lines = raw.split(/\r?\n/);
  const sections: RawSection[] = [];
  let current: RawSection = { section: null, heading: null, text: '' };

  const flush = () => {
    if (current.text.trim().length > 0) sections.push({ ...current, text: current.text.trim() });
  };

  for (const line of lines) {
    const m = line.match(SECTION_RE);
    const h = line.match(HEADING_RE);
    if (m) {
      flush();
      current = { section: m[1] ?? null, heading: m[2]?.trim() ?? null, text: '' };
    } else if (h) {
      flush();
      current = { section: null, heading: `${h[1]} ${h[2]}`.trim(), text: '' };
    } else {
      current.text += line + '\n';
    }
  }
  flush();
  return sections;
}

export interface ChunkOptions {
  /** Soft target — chunker tries not to exceed this. */
  targetTokens?: number;
  /** Overlap between chunks (tokens) — keeps cross-paragraph context. */
  overlapTokens?: number;
}

/**
 * Chunk a section's text into ~targetTokens slices while respecting
 * paragraph boundaries. We overlap by `overlapTokens` to preserve coreference.
 */
export function chunkSection(section: RawSection, opts: ChunkOptions = {}): Chunk[] {
  const targetTokens = opts.targetTokens ?? 450;
  const overlapTokens = opts.overlapTokens ?? 60;
  const paragraphs = section.text.split(/\n{2,}/).map((p) => p.trim()).filter(Boolean);

  const out: Chunk[] = [];
  let buf: string[] = [];
  let bufTokens = 0;
  let ordinal = 0;

  const push = () => {
    if (bufTokens === 0) return;
    const content = buf.join('\n\n');
    out.push({
      section: section.section,
      heading: section.heading,
      content,
      ordinal: ordinal++,
      tokens: bufTokens,
    });
    // Carry overlap.
    const tail = takeTailTokens(content, overlapTokens);
    buf = tail ? [tail] : [];
    bufTokens = tail ? estimateTokens(tail) : 0;
  };

  for (const p of paragraphs) {
    const t = estimateTokens(p);
    if (bufTokens + t > targetTokens && bufTokens > 0) push();
    buf.push(p);
    bufTokens += t;
  }
  push();
  return out;
}

function takeTailTokens(s: string, n: number): string {
  const approxChars = n * 4;
  if (s.length <= approxChars) return s;
  return s.slice(-approxChars);
}

/** Top-level helper: full doc text → list of chunks. */
export function chunkDocument(raw: string, opts?: ChunkOptions): Chunk[] {
  const sections = splitIntoSections(raw);
  let ordinal = 0;
  return sections.flatMap((s) =>
    chunkSection(s, opts).map((c) => ({ ...c, ordinal: ordinal++ })),
  );
}

/**
 * Hybrid retriever — combines vector similarity with lexical trigram match.
 *
 * Why hybrid?
 *   - Pure vector retrieval misses exact code references like "§408(k)".
 *   - Pure lexical retrieval misses semantically similar but differently worded
 *     passages.
 *
 * We fetch the top-K from each side, fuse with Reciprocal Rank Fusion (RRF),
 * then optionally rerank via cross-encoder (LLM judge for top candidates).
 */
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { embedText } from '@/lib/ai/gateway';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('rag');

export interface RetrievedChunk {
  id: string;
  documentId: string;
  citationKey: string;
  section: string | null;
  heading: string | null;
  content: string;
  vectorScore: number;
  lexicalScore: number;
  rrfScore: number;
}

export interface RetrieveOptions {
  k?: number;
  vectorK?: number;
  lexicalK?: number;
  /** Optional citation key filter, e.g. ["Pub 590-A", "IRC §219"]. */
  citationFilter?: string[];
}

const RRF_K = 60;

export async function retrieve(query: string, opts: RetrieveOptions = {}): Promise<RetrievedChunk[]> {
  const k = opts.k ?? 8;
  const vk = opts.vectorK ?? 20;
  const lk = opts.lexicalK ?? 20;

  log.info('retrieve_start', {
    query: query.slice(0, 60),
    k,
    citationFilter: opts.citationFilter?.length ? opts.citationFilter : null,
  });
  const embedTimer = log.timer('embed_done');
  const embedding = await embedText(query);
  embedTimer({ dims: embedding.length });
  const embeddingLiteral = `[${embedding.join(',')}]`;

  // --- Vector recall (cosine distance via pgvector <=>) ---
  const filterSql = opts.citationFilter?.length
    ? sql`AND d.citation_key = ANY(${sql.raw(`ARRAY[${opts.citationFilter.map((c) => `'${c.replace(/'/g, "''")}'`).join(',')}]`)})`
    : sql``;

  type Row = {
    id: string;
    document_id: string;
    citation_key: string;
    section: string | null;
    heading: string | null;
    content: string;
    score: number;
  };

  // Driver-agnostic unwrap: postgres-js returns an array; neon-http returns {rows, rowCount, ...}.
  const exec = async (q: ReturnType<typeof sql>): Promise<Row[]> => {
    const r = (await db.execute(q)) as unknown;
    const rows = Array.isArray(r) ? (r as Row[]) : ((r as { rows: Row[] }).rows ?? []);
    return rows;
  };

  const vectorRows = await exec(sql`
    SELECT c.id, c.document_id, d.citation_key, c.section, c.heading, c.content,
           1 - (c.embedding <=> ${embeddingLiteral}::vector) AS score
    FROM irs_chunks c
    JOIN irs_documents d ON d.id = c.document_id
    WHERE c.embedding IS NOT NULL ${filterSql}
    ORDER BY c.embedding <=> ${embeddingLiteral}::vector
    LIMIT ${vk}
  `);

  // --- Lexical recall (trigram similarity) ---
  const lexicalRows = await exec(sql`
    SELECT c.id, c.document_id, d.citation_key, c.section, c.heading, c.content,
           similarity(c.content, ${query}) AS score
    FROM irs_chunks c
    JOIN irs_documents d ON d.id = c.document_id
    WHERE c.content % ${query} ${filterSql}
    ORDER BY score DESC
    LIMIT ${lk}
  `);

  // --- Reciprocal Rank Fusion ---
  const acc = new Map<string, RetrievedChunk>();
  const merge = (rows: typeof vectorRows, kind: 'vector' | 'lexical') => {
    rows.forEach((row, idx) => {
      const prev = acc.get(row.id);
      const rrf = 1 / (RRF_K + idx + 1);
      if (prev) {
        prev.rrfScore += rrf;
        if (kind === 'vector') prev.vectorScore = row.score;
        else prev.lexicalScore = row.score;
      } else {
        acc.set(row.id, {
          id: row.id,
          documentId: row.document_id,
          citationKey: row.citation_key,
          section: row.section,
          heading: row.heading,
          content: row.content,
          vectorScore: kind === 'vector' ? row.score : 0,
          lexicalScore: kind === 'lexical' ? row.score : 0,
          rrfScore: rrf,
        });
      }
    });
  };
  merge(vectorRows, 'vector');
  merge(lexicalRows, 'lexical');

  const ranked = [...acc.values()].sort((a, b) => b.rrfScore - a.rrfScore).slice(0, k);
  log.info('retrieve_done', {
    vectorHits: vectorRows.length,
    lexicalHits: lexicalRows.length,
    fused: acc.size,
    returned: ranked.length,
    topCitations: ranked.slice(0, 3).map((r) => r.citationKey),
    topScore: ranked[0]?.rrfScore ?? 0,
  });
  return ranked;
}

/** Average retrieval quality — used as a confidence input. */
export function retrievalConfidence(chunks: RetrievedChunk[]): number {
  if (chunks.length === 0) return 0;
  const blended = chunks.map((c) => 0.7 * c.vectorScore + 0.3 * c.lexicalScore);
  return Math.min(1, blended.reduce((a, b) => a + b, 0) / chunks.length);
}

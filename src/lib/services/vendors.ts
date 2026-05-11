/**
 * Vendor recommendation service.
 *
 * Two-pass selection:
 *   1. Hard filter by category and state availability (deterministic).
 *   2. Rank within filter by vector similarity to a natural-language need.
 *
 * We never let the LLM pick vendors — only the deterministic filter + vector
 * rank does that. The LLM at most writes the one-line "why this fits".
 */
import { sql } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { vendors } from '@/lib/db/schema';
import { embedText } from '@/lib/ai/gateway';

export interface VendorMatch {
  id: string;
  name: string;
  category: string;
  description: string;
  url: string | null;
  rating: string | null;
  similarity: number;
}

export async function recommendVendors(args: {
  category: string;
  need: string;
  state?: string;
  limit?: number;
}): Promise<VendorMatch[]> {
  const embedding = await embedText(args.need);
  const literal = `[${embedding.join(',')}]`;
  const limit = args.limit ?? 5;

  const stateClause = args.state
    ? sql`AND (states = '[]'::jsonb OR states @> ${JSON.stringify([args.state])}::jsonb)`
    : sql``;

  const r = (await db.execute(sql`
    SELECT id, name, category, description, url, rating,
           1 - (embedding <=> ${literal}::vector) AS similarity
    FROM vendors
    WHERE is_active = true
      AND category = ${args.category}
      AND embedding IS NOT NULL
      ${stateClause}
    ORDER BY embedding <=> ${literal}::vector
    LIMIT ${limit}
  `)) as unknown;
  // Driver-agnostic: postgres-js → array; neon-http → {rows, rowCount, ...}
  const rows = Array.isArray(r) ? (r as VendorMatch[]) : ((r as { rows: VendorMatch[] }).rows ?? []);
  return rows;
}

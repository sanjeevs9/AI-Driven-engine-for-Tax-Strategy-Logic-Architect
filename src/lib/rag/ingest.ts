/**
 * IRS document ingestion pipeline.
 *
 * Flow:  raw text → chunker → embedder → upsert into Postgres.
 *
 * Idempotent: documents are keyed by (citationKey, publishedYear) and a sha256
 * of the source content is stored so re-ingestion is a no-op unless the text
 * changes.
 */
import crypto from 'node:crypto';
import { eq, and } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { irsChunks, irsDocuments } from '@/lib/db/schema';
import type { docSourceEnum } from '@/lib/db/schema';
import { chunkDocument } from './chunker';
import { embedText } from '@/lib/ai/gateway';
import { logAudit } from '@/lib/audit/logger';

type DocSource = (typeof docSourceEnum.enumValues)[number];

export interface IngestInput {
  source: DocSource;
  citationKey: string;
  title: string;
  publishedYear: number;
  url?: string;
  effectiveDate?: Date;
  rawText: string;
}

export interface IngestResult {
  documentId: string;
  chunksInserted: number;
  skipped: boolean;
}

export async function ingestIrsDocument(input: IngestInput): Promise<IngestResult> {
  const sha = crypto.createHash('sha256').update(input.rawText).digest('hex');

  const existing = await db
    .select()
    .from(irsDocuments)
    .where(
      and(eq(irsDocuments.citationKey, input.citationKey), eq(irsDocuments.publishedYear, input.publishedYear)),
    )
    .limit(1);

  if (existing[0] && existing[0].sha256 === sha) {
    return { documentId: existing[0].id, chunksInserted: 0, skipped: true };
  }

  // Insert (or replace) the parent document row.
  const [doc] = existing[0]
    ? await db
        .update(irsDocuments)
        .set({ title: input.title, url: input.url, sha256: sha, effectiveDate: input.effectiveDate })
        .where(eq(irsDocuments.id, existing[0].id))
        .returning()
    : await db
        .insert(irsDocuments)
        .values({
          source: input.source,
          citationKey: input.citationKey,
          title: input.title,
          publishedYear: input.publishedYear,
          url: input.url,
          effectiveDate: input.effectiveDate,
          sha256: sha,
        })
        .returning();

  // Replace chunks wholesale — cheaper than diffing for MVP.
  if (existing[0]) {
    await db.delete(irsChunks).where(eq(irsChunks.documentId, doc.id));
  }

  const chunks = chunkDocument(input.rawText);
  let inserted = 0;
  for (const c of chunks) {
    const embedding = await embedText(`${doc.title}\n${c.heading ?? ''}\n${c.content}`);
    await db.insert(irsChunks).values({
      documentId: doc.id,
      section: c.section,
      heading: c.heading,
      content: c.content,
      tokens: c.tokens,
      ordinal: c.ordinal,
      embedding,
    });
    inserted += 1;
  }

  await logAudit({
    action: 'retrieval',
    targetType: 'irs_document',
    targetId: doc.id,
    metadata: { citationKey: doc.citationKey, chunks: inserted, sha },
  });

  return { documentId: doc.id, chunksInserted: inserted, skipped: false };
}

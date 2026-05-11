/**
 * POST /api/ingest — admin-only RAG corpus ingestion endpoint.
 *
 * In MVP we trust an `x-admin-token` header. Replace with a proper role check
 * once Auth.js / Clerk is wired in.
 */
import { NextResponse } from 'next/server';
import { ingestIrsDocument } from '@/lib/rag/ingest';
import { z } from 'zod';

export const runtime = 'nodejs';
export const maxDuration = 300;

const ingestSchema = z.object({
  source: z.enum([
    'irs_publication',
    'internal_revenue_code',
    'treasury_regulation',
    'revenue_ruling',
    'form_instruction',
    'internal_note',
  ]),
  citationKey: z.string().min(2),
  title: z.string().min(2),
  publishedYear: z.number().int().min(1990).max(2100),
  url: z.string().url().optional(),
  effectiveDate: z.string().datetime().optional(),
  rawText: z.string().min(50),
});

export async function POST(req: Request) {
  const token = req.headers.get('x-admin-token');
  if (!token || token !== process.env.ADMIN_INGEST_TOKEN) {
    return NextResponse.json({ error: 'forbidden' }, { status: 403 });
  }

  const json = await req.json();
  const parsed = ingestSchema.safeParse(json);
  if (!parsed.success) {
    return NextResponse.json({ error: 'invalid', issues: parsed.error.issues }, { status: 400 });
  }
  const result = await ingestIrsDocument({
    ...parsed.data,
    effectiveDate: parsed.data.effectiveDate ? new Date(parsed.data.effectiveDate) : undefined,
  });
  return NextResponse.json(result);
}

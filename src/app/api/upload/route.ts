/**
 * POST /api/upload — multipart form upload of a 1040 PDF.
 * Parses, persists line items, and returns a summary.
 */
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/security/auth';
import { parseForm1040Pdf } from '@/lib/parsing/form1040';
import { getProfileByUserId, saveParsedReturn, upsertProfile } from '@/lib/services/taxpayer';
import { logAudit } from '@/lib/audit/logger';
import { getLogger, fmtBytes } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 60;

const log = getLogger('upload');

export async function POST(req: Request) {
  const reqTimer = log.timer('request_complete');
  const session = await requireSession();
  if (session instanceof Response) {
    log.warn('unauthorized', { hint: 'sign in at /signin first' });
    return session;
  }
  log.info('auth_ok', { userId: session.sub });

  const form = await req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) {
    log.warn('missing_file');
    return NextResponse.json({ error: 'file is required' }, { status: 400 });
  }
  if (file.size > 8 * 1024 * 1024) {
    log.warn('file_too_large', { size: fmtBytes(file.size) });
    return NextResponse.json({ error: 'PDF exceeds 8MB limit' }, { status: 413 });
  }

  log.info('pdf_received', { name: file.name, size: fmtBytes(file.size), type: file.type });
  const buffer = Buffer.from(await file.arrayBuffer());

  await logAudit({
    action: 'pdf_uploaded',
    actorUserId: session.sub,
    metadata: { name: file.name, size: file.size },
  });

  const parseTimer = log.timer('parse_complete');
  const parsed = await parseForm1040Pdf(buffer);
  parseTimer();

  log.info('parse_summary', {
    taxYear: parsed.taxYear,
    filingStatus: parsed.filingStatus,
    lineItems: parsed.lineItems.length,
    parsedBy: parsed.parsingModel,
    confidence: parsed.parsingConfidence,
    needsReview: parsed.needsReview,
  });

  let profile = await getProfileByUserId(session.sub);
  if (!profile) {
    log.info('profile_create', { filingStatus: parsed.filingStatus });
    await upsertProfile({ userId: session.sub, filingStatus: parsed.filingStatus ?? undefined });
    profile = await getProfileByUserId(session.sub);
  } else if (parsed.filingStatus && profile.filingStatus !== parsed.filingStatus) {
    log.info('profile_update_filing_status', { from: profile.filingStatus, to: parsed.filingStatus });
    await upsertProfile({ userId: session.sub, filingStatus: parsed.filingStatus });
  } else {
    log.info('profile_unchanged', { profileId: profile.id });
  }

  if (!profile) {
    log.error('profile_create_failed');
    return NextResponse.json({ error: 'Could not create profile' }, { status: 500 });
  }

  const saveTimer = log.timer('persist_complete', { profileId: profile.id });
  const row = await saveParsedReturn({
    profileId: profile.id,
    pdfBuffer: buffer,
    parsed,
  });
  saveTimer();

  log.info('return_saved', {
    returnId: row.id,
    taxYear: row.taxYear,
    agi: Number(row.agi ?? 0),
    taxableIncome: Number(row.taxableIncome ?? 0),
    totalTax: Number(row.totalTax ?? 0),
  });

  reqTimer();
  return NextResponse.json({
    returnId: row.id,
    taxYear: row.taxYear,
    parsingConfidence: Number(row.parsingConfidence ?? 0),
    needsReview: parsed.needsReview,
    headline: {
      agi: Number(row.agi ?? 0),
      taxableIncome: Number(row.taxableIncome ?? 0),
      totalTax: Number(row.totalTax ?? 0),
      effectiveRate: Number(row.effectiveRate ?? 0),
    },
    lineItems: parsed.lineItems,
  });
}

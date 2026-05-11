/**
 * POST /api/roadmap — runs rules + RAG + LLM narration and returns a roadmap.
 */
import { NextResponse } from 'next/server';
import { requireSession } from '@/lib/security/auth';
import { getProfileByUserId } from '@/lib/services/taxpayer';
import { buildFactsForProfile } from '@/lib/services/facts-builder';
import { generateRoadmap } from '@/lib/services/roadmap';
import { db } from '@/lib/db/client';
import { recommendations, recommendationCitations, irsChunks, irsDocuments, strategies } from '@/lib/db/schema';
import { desc, eq, inArray } from 'drizzle-orm';
import { getLogger } from '@/lib/utils/logger';

export const runtime = 'nodejs';
export const maxDuration = 300;

const log = getLogger('roadmap');

/**
 * GET /api/roadmap — returns previously generated recommendations + citations.
 * No LLM calls. Used to hydrate the page on mount.
 */
export async function GET() {
  const session = await requireSession();
  if (session instanceof Response) return session;

  const profile = await getProfileByUserId(session.sub);
  if (!profile) return NextResponse.json({ recommendations: [] });

  const recs = await db
    .select({
      r: recommendations,
      s: strategies,
    })
    .from(recommendations)
    .leftJoin(strategies, eq(recommendations.strategyId, strategies.id))
    .where(eq(recommendations.profileId, profile.id))
    .orderBy(desc(recommendations.priority));

  if (recs.length === 0) return NextResponse.json({ recommendations: [] });

  const recIds = recs.map((r) => r.r.id);
  const cites = await db
    .select({
      c: recommendationCitations,
      chunk: irsChunks,
      doc: irsDocuments,
    })
    .from(recommendationCitations)
    .leftJoin(irsChunks, eq(recommendationCitations.chunkId, irsChunks.id))
    .leftJoin(irsDocuments, eq(irsChunks.documentId, irsDocuments.id))
    .where(inArray(recommendationCitations.recommendationId, recIds));

  const citesByReco = new Map<string, Array<{ id: string; key: string; section: string | null; excerpt: string }>>();
  for (const c of cites) {
    if (!c.chunk || !c.doc) continue;
    const arr = citesByReco.get(c.c.recommendationId) ?? [];
    arr.push({
      id: c.chunk.id,
      key: c.doc.citationKey,
      section: c.chunk.section,
      excerpt: c.c.excerpt ?? c.chunk.content.slice(0, 400),
    });
    citesByReco.set(c.c.recommendationId, arr);
  }

  const recommendationsOut = recs.map(({ r, s }) => ({
    strategyKey: s?.key ?? '',
    name: s?.name ?? '',
    status: r.status,
    estimatedSavings: r.estimatedSavings != null ? Number(r.estimatedSavings) : null,
    priority: r.priority,
    confidence: Number(r.confidence ?? 0),
    rationale: r.rationale ?? '',
    actionSteps: r.actionSteps ?? [],
    deadlines: (r.deadlines as Array<{ label: string; date: string }> | null) ?? [],
    citations: citesByReco.get(r.id) ?? [],
  }));

  log.info('roadmap_loaded', { recommendations: recommendationsOut.length });
  return NextResponse.json({ recommendations: recommendationsOut, roadmap: null });
}

export async function POST(req: Request) {
  const reqTimer = log.timer('api_request_done');
  const session = await requireSession();
  if (session instanceof Response) {
    log.warn('unauthorized', { hint: 'sign in at /signin first' });
    return session;
  }
  log.info('api_request_start', { userId: session.sub });

  const body = (await req.json().catch(() => ({}))) as {
    horizonYears?: number;
    overrides?: Partial<Awaited<ReturnType<typeof buildFactsForProfile>>>;
  };

  const profile = await getProfileByUserId(session.sub);
  if (!profile) {
    log.warn('no_profile_found', { userId: session.sub });
    return NextResponse.json({ error: 'No taxpayer profile found' }, { status: 404 });
  }

  const factsTimer = log.timer('facts_built');
  const facts = { ...(await buildFactsForProfile(profile.id)), ...(body.overrides ?? {}) };
  factsTimer({
    taxYear: facts.taxYear,
    agi: facts.agi,
    filingStatus: facts.filingStatus,
    overridesProvided: Object.keys(body.overrides ?? {}).length,
  });

  const bundle = await generateRoadmap({
    profileId: profile.id,
    facts,
    horizonYears: body.horizonYears,
  });

  // Notifications are intentionally disabled for the MVP — see /notifications page.

  reqTimer({ recommendations: bundle.recommendations.length });
  return NextResponse.json({
    roadmap: bundle.roadmap,
    recommendations: bundle.recommendations,
  });
}

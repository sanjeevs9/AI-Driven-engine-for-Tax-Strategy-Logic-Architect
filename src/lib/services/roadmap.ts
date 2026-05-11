/**
 * Roadmap orchestrator.
 *
 * This is the "brain" surface that the API route calls. It is the only place
 * where deterministic rules, RAG retrieval, and LLM narration intersect.
 *
 *   facts ─▶ evaluateAll() ─▶ for each eligible rule:
 *                                retrieve()  ─▶ narrate (LLM, schema-constrained)
 *                                                                │
 *                                                                ▼
 *                                                 persist Recommendation + citations
 *
 *                            ─▶ compose Wealth Roadmap (LLM, schema-constrained)
 */
import { db } from '@/lib/db/client';
import { recommendations, recommendationCitations, strategies as strategiesTable } from '@/lib/db/schema';
import { evaluateAll } from '@/lib/rules/engine';
import type { EngineOutput } from '@/lib/rules/engine';
import type { Strategy, RuleResult, TaxpayerFacts } from '@/lib/rules/types';
import { retrieve, retrievalConfidence } from '@/lib/rag/retriever';
import { llmObject } from '@/lib/ai/gateway';
import { narrationPrompt, roadmapPrompt } from '@/lib/ai/prompts';
import { narrationSchema, roadmapSchema, type Roadmap } from '@/lib/ai/schemas';
import { compositeConfidence } from '@/lib/utils/confidence';
import { logAudit } from '@/lib/audit/logger';
import { eq } from 'drizzle-orm';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('roadmap');

export interface GeneratedRecommendation {
  strategyKey: string;
  name: string;
  status: RuleResult['status'];
  estimatedSavings: number | null;
  priority: number;
  confidence: number;
  ruleCertainty: number;
  retrievalScore: number;
  llmConfidence: number;
  rationale: string;
  actionSteps: string[];
  deadlines: Array<{ label: string; date: string }>;
  citations: Array<{ id: string; key: string; section: string | null; excerpt: string }>;
}

export interface RoadmapBundle {
  roadmap: Roadmap;
  recommendations: GeneratedRecommendation[];
  engineOutput: EngineOutput;
}

export async function generateRoadmap(args: {
  profileId: string;
  returnId?: string;
  facts: TaxpayerFacts;
  horizonYears?: number;
}): Promise<RoadmapBundle> {
  const horizon = args.horizonYears ?? 5;
  const overallTimer = log.timer('roadmap_done');
  log.info('roadmap_start', {
    profileId: args.profileId,
    taxYear: args.facts.taxYear,
    horizon,
  });

  // Single-document mode: wipe ANY prior recommendations for this profile so
  // re-running doesn't accumulate duplicates. recommendation_citations cascade.
  const wiped = await db
    .delete(recommendations)
    .where(eq(recommendations.profileId, args.profileId))
    .returning();
  if (wiped.length > 0) {
    log.info('prior_recommendations_wiped', { count: wiped.length });
  }

  const engine = evaluateAll(args.facts);
  const recos: GeneratedRecommendation[] = [];
  const candidates = engine.results.filter((r) => r.result.status !== 'ineligible');
  log.info('candidates_to_narrate', {
    count: candidates.length,
    keys: candidates.map((c) => c.strategy.key),
  });

  for (const { strategy, result } of engine.results) {
    if (result.status === 'ineligible') {
      log.debug('skip_ineligible', { key: strategy.key });
      continue;
    }

    log.info('narrate_start', {
      key: strategy.key,
      status: result.status,
      citations: result.requiredCitations,
    });

    const query = `${strategy.name}. ${result.reason ?? strategy.description}`;
    const chunks = await retrieve(query, {
      k: 6,
      citationFilter: result.requiredCitations,
    });

    if (chunks.length === 0) {
      log.warn('no_chunks_found', { key: strategy.key, citations: result.requiredCitations });
      continue;
    }

    const retrievalScore = retrievalConfidence(chunks);
    const citationsForLlm = chunks.map((c) => ({
      id: c.id,
      key: c.citationKey,
      section: c.section,
      excerpt: c.content.slice(0, 600),
    }));

    const narrationInput = {
      strategy: { key: strategy.key, name: strategy.name, description: strategy.description },
      ruleResult: {
        status: result.status,
        estimatedSavings: result.estimatedSavings,
        eligibility: result.eligibility,
        assumptions: result.assumptions,
      },
      taxpayer: {
        filingStatus: args.facts.filingStatus,
        agi: args.facts.agi,
        state: args.facts.state,
        age: args.facts.age,
        goals: args.facts.goals,
      },
      citations: citationsForLlm,
    };

    const llmTimer = log.timer('llm_narration_done', { key: strategy.key });
    const { system, prompt } = narrationPrompt(narrationInput);
    const { object: narration, usage } = await llmObject({
      system,
      prompt,
      schema: narrationSchema,
      modelKey: 'reasoning',
      temperature: 0,
    });
    llmTimer({ tokens: usage?.totalTokens ?? null, llmConfidence: narration.llmConfidence });

    const validIds = new Set(citationsForLlm.map((c) => c.id));
    const grounded = narration.citationIds.filter((id) => validIds.has(id));
    const hallucinated = narration.citationIds.filter((id) => !validIds.has(id));
    if (hallucinated.length > 0) {
      log.warn('citation_hallucination_dropped', {
        key: strategy.key,
        dropped: hallucinated.length,
        kept: grounded.length,
      });
    }
    if (grounded.length === 0) {
      log.error('recommendation_rejected', {
        key: strategy.key,
        reason: 'no_grounded_citation',
        returnedByLLM: narration.citationIds,
      });
      await logAudit({
        action: 'llm_invocation',
        profileId: args.profileId,
        targetType: 'recommendation_rejected',
        metadata: { strategy: strategy.key, reason: 'no_grounded_citation', returned: narration.citationIds },
        requestPayload: narrationInput,
      });
      continue;
    }

    // Second hallucination wall: scan free-text for IRC/Pub tokens that aren't
    // present in any supplied chunk. The structured `citationIds` check above
    // protects the citations panel; this protects the rationale prose.
    //
    // "Grounded" means the token appears either as a chunk's citation_key OR
    // anywhere in a chunk's body. The latter matters because e.g. a Pub 590-A
    // chunk legitimately discusses "Form 8606", and the LLM repeating that is
    // faithful narration, not hallucination.
    const proseTokens = extractCitationTokens(
      [narration.summary, ...narration.actionSteps].join('\n'),
    );
    const knownCitations = new Set<string>();
    for (const c of citationsForLlm) {
      knownCitations.add(normalizeCitation(c.key));
      for (const t of extractCitationTokens(c.excerpt)) {
        knownCitations.add(normalizeCitation(t));
      }
    }
    const proseHallucinations = proseTokens.filter((t) => !knownCitations.has(normalizeCitation(t)));
    if (proseHallucinations.length > 0) {
      log.error('recommendation_rejected', {
        key: strategy.key,
        reason: 'prose_citation_hallucination',
        tokens: proseHallucinations,
      });
      await logAudit({
        action: 'llm_invocation',
        profileId: args.profileId,
        targetType: 'recommendation_rejected',
        metadata: { strategy: strategy.key, reason: 'prose_citation_hallucination', tokens: proseHallucinations },
        requestPayload: narrationInput,
      });
      continue;
    }

    const confidence = compositeConfidence({
      ruleCertainty: result.ruleCertainty,
      retrievalScore,
      llmConfidence: narration.llmConfidence,
    });

    log.info('recommendation_accepted', {
      key: strategy.key,
      groundedCitations: grounded.length,
      confidence,
      ruleCertainty: result.ruleCertainty,
      retrievalScore,
      llmConfidence: narration.llmConfidence,
    });

    const generated: GeneratedRecommendation = {
      strategyKey: strategy.key,
      name: strategy.name,
      status: result.status,
      estimatedSavings: result.estimatedSavings,
      priority: result.priority,
      confidence,
      ruleCertainty: result.ruleCertainty,
      retrievalScore,
      llmConfidence: narration.llmConfidence,
      rationale: narration.summary,
      actionSteps: narration.actionSteps,
      deadlines: narration.deadlines && narration.deadlines.length
        ? narration.deadlines
        : (result.deadlines ?? []),
      citations: citationsForLlm.filter((c) => grounded.includes(c.id)),
    };

    recos.push(generated);

    const persistTimer = log.timer('persist_recommendation', { key: strategy.key });
    await persistRecommendation({
      profileId: args.profileId,
      returnId: args.returnId,
      strategy,
      result,
      generated,
    });
    persistTimer();
  }

  log.info('compose_roadmap_start', { groundedRecos: recos.length });

  // If nothing survived narration (empty corpus, every rec rejected for lack
  // of citations, or every strategy ineligible) we MUST NOT call the composer:
  // `roadmapSchema.quarters.min(1)` would fail validation and the route 500s.
  // Return a structured "we need more info" roadmap instead.
  let roadmap: Roadmap;
  let roadmapUsage: { totalTokens?: number | null } | null | undefined = null;
  if (recos.length === 0) {
    log.warn('roadmap_empty_no_grounded_recos', {
      candidates: candidates.length,
      reason:
        candidates.length === 0
          ? 'no_eligible_strategies'
          : 'all_candidates_dropped_for_missing_citations',
    });
    roadmap = {
      headline: 'No grounded recommendations yet — upload a complete 1040 to get started.',
      quarters: [
        {
          label: `Q${Math.floor((new Date().getMonth()) / 3) + 1} ${new Date().getFullYear()}`,
          focus: 'Collect missing facts',
          items: [
            {
              recommendation: 'Upload a complete Form 1040 PDF',
              why: 'The rule engine needs at least AGI, taxable income, and filing status to evaluate strategies.',
              dueBy: null,
            },
          ],
        },
      ],
      longTerm: ['Complete profile inputs (HDHP coverage, employer plan, contributions) to unlock more strategies.'],
    };
  } else {
    const composeTimer = log.timer('compose_roadmap_done');
    const { system, prompt } = roadmapPrompt({
      taxpayerSummary: summarizeTaxpayer(args.facts),
      horizonYears: horizon,
      recommendations: recos.map((r) => ({
        name: r.name,
        status: r.status,
        estimatedSavings: r.estimatedSavings,
        priority: r.priority,
        rationale: r.rationale,
      })),
    });
    const composed = await llmObject({
      system,
      prompt,
      schema: roadmapSchema,
      modelKey: 'reasoning',
      temperature: 0.1,
    });
    roadmap = composed.object;
    roadmapUsage = composed.usage;
    composeTimer({ quarters: roadmap.quarters.length, longTerm: roadmap.longTerm.length, tokens: roadmapUsage?.totalTokens ?? null });
  }

  await logAudit({
    action: 'roadmap_generated',
    profileId: args.profileId,
    metadata: { strategiesEvaluated: engine.results.length, recommendations: recos.length, horizon },
    requestPayload: { facts: args.facts, recos: recos.map((r) => r.strategyKey) },
  });
  overallTimer({ recommendations: recos.length, quarters: roadmap.quarters.length });

  return { roadmap, recommendations: recos, engineOutput: engine };
}

// Matches "IRC §401(k)", "§408A(c)(3)", "Pub 590-A", "Publication 969",
// "Form 8880", "Notice 2014-54", "Rev. Rul. 2019-19". Both ASCII "§" and "Section"
// forms are normalized so the comparison ignores whitespace and § vs Sec.
const CITATION_RE =
  /\b(?:IRC\s*)?§\s*[\d]+[A-Za-z]?(?:\([^)]+\))*|\bSection\s*\d+[A-Za-z]?(?:\([^)]+\))*|\bPub(?:lication)?\.?\s*\d+[\-A-Z]*|\bForm\s+\d+[A-Z\-]*|\bNotice\s+\d{4}-\d+|\bRev\.?\s*Rul\.?\s*\d{4}-\d+/gi;

function extractCitationTokens(text: string): string[] {
  return Array.from(text.matchAll(CITATION_RE)).map((m) => m[0]);
}

function normalizeCitation(s: string): string {
  return s
    .toLowerCase()
    .replace(/section/gi, '§')
    .replace(/publication/gi, 'pub')
    .replace(/\s+/g, '')
    .replace(/\./g, '');
}

function summarizeTaxpayer(f: TaxpayerFacts): string {
  return [
    `Filing status: ${f.filingStatus}`,
    `Age: ${f.age}${f.spouseAge ? ` (spouse ${f.spouseAge})` : ''}`,
    `State: ${f.state}`,
    `AGI: $${f.agi.toLocaleString()}`,
    `Marginal rate: ${(f.marginalRate * 100).toFixed(1)}%`,
    `Goals: ${f.goals.join(', ') || 'none stated'}`,
  ].join(' • ');
}

async function persistRecommendation(args: {
  profileId: string;
  returnId?: string;
  strategy: Strategy;
  result: RuleResult;
  generated: GeneratedRecommendation;
}) {
  // Ensure the strategy row exists (lazy upsert).
  const [strategyRow] = await db
    .select()
    .from(strategiesTable)
    .where(eq(strategiesTable.key, args.strategy.key))
    .limit(1);
  const strategyRowId =
    strategyRow?.id ??
    (
      await db
        .insert(strategiesTable)
        .values({
          key: args.strategy.key,
          name: args.strategy.name,
          category: args.strategy.category,
          description: args.strategy.description,
          defaultCitations: args.strategy.defaultCitations,
          taxYear: args.strategy.taxYear,
        })
        .returning()
    )[0].id;

  const [reco] = await db
    .insert(recommendations)
    .values({
      profileId: args.profileId,
      returnId: args.returnId ?? null,
      strategyId: strategyRowId,
      status: args.result.status,
      estimatedSavings: args.generated.estimatedSavings?.toString() ?? null,
      priority: args.generated.priority,
      confidence: args.generated.confidence.toString(),
      ruleCertainty: args.generated.ruleCertainty.toString(),
      retrievalScore: args.generated.retrievalScore.toString(),
      llmConfidence: args.generated.llmConfidence.toString(),
      rationale: args.generated.rationale,
      actionSteps: args.generated.actionSteps,
      assumptions: args.result.assumptions,
      deadlines: args.generated.deadlines,
    })
    .returning();

  if (args.generated.citations.length > 0) {
    await db.insert(recommendationCitations).values(
      args.generated.citations.map((c, i) => ({
        recommendationId: reco.id,
        chunkId: c.id,
        relevance: (1 - i * 0.05).toFixed(3),
        excerpt: c.excerpt.slice(0, 400),
      })),
    );
  }

  await logAudit({
    action: 'strategy_evaluated',
    profileId: args.profileId,
    targetType: 'recommendation',
    targetId: reco.id,
    metadata: {
      strategy: args.strategy.key,
      status: args.result.status,
      confidence: args.generated.confidence,
      citations: args.generated.citations.map((c) => c.key),
    },
  });
}

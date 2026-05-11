/**
 * Rule engine.
 *
 * The engine is intentionally dumb: it iterates the strategy registry,
 * runs every `evaluate(facts)`, and returns the results sorted by priority.
 * No LLM is called here — the AI layer narrates *after* this returns.
 */
import type { RuleResult, Strategy, TaxpayerFacts } from './types';
import { STRATEGY_REGISTRY } from './registry';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('rules');

export interface EngineOutput {
  facts: TaxpayerFacts;
  results: Array<{ strategy: Strategy; result: RuleResult }>;
  evaluatedAt: string;
}

export function evaluateAll(facts: TaxpayerFacts): EngineOutput {
  const applicable = STRATEGY_REGISTRY.filter((s) => s.taxYear === facts.taxYear);
  log.info('eval_start', {
    taxYear: facts.taxYear,
    filingStatus: facts.filingStatus,
    agi: facts.agi,
    marginal: facts.marginalRate,
    registryCount: STRATEGY_REGISTRY.length,
    applicableCount: applicable.length,
  });

  const evaluated = applicable.map((strategy) => {
    const result = strategy.evaluate(facts);
    log.info('rule_evaluated', {
      key: strategy.key,
      status: result.status,
      savings: result.estimatedSavings ?? 0,
      priority: result.priority,
      certainty: result.ruleCertainty,
    });
    return { strategy, result };
  });

  evaluated.sort((a, b) => b.result.priority - a.result.priority);

  const eligible = evaluated.filter((e) => e.result.status === 'eligible').length;
  const needsInfo = evaluated.filter((e) => e.result.status === 'needs_more_info').length;
  const ineligible = evaluated.filter((e) => e.result.status === 'ineligible').length;
  log.info('eval_done', { eligible, needsInfo, ineligible });

  return {
    facts,
    results: evaluated,
    evaluatedAt: new Date().toISOString(),
  };
}

/** Quick rule-only summary — used by ranking heuristics and tests. */
export function topSavings(out: EngineOutput, n = 5) {
  return out.results
    .filter((r) => r.result.status === 'eligible' && (r.result.estimatedSavings ?? 0) > 0)
    .slice(0, n);
}

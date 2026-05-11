/**
 * Pure types for the deterministic rule engine. No I/O, no LLMs here.
 */

export interface TaxpayerFacts {
  taxYear: number;
  filingStatus:
    | 'single'
    | 'married_filing_jointly'
    | 'married_filing_separately'
    | 'head_of_household'
    | 'qualifying_surviving_spouse';
  age: number;
  spouseAge?: number;
  state: string;

  // Income
  wages: number;
  selfEmploymentIncome: number;
  agi: number;
  modifiedAgi: number;
  taxableIncome: number;
  marginalRate: number;
  effectiveRate: number;

  // Workplace + retirement context
  hasEmployer401k: boolean;
  employer401kMatchPct: number | null;
  current401kContribution: number;
  traditionalIraContribution: number;
  rothIraContribution: number;
  coveredByEmployerPlan: boolean;
  spouseCoveredByEmployerPlan: boolean;

  // Health
  hasHdhp: boolean;
  hdhpCoverage: 'self' | 'family' | null;
  currentHsaContribution: number;

  // Investments
  unrealizedLosses: number;
  realizedShortTermGains: number;
  realizedLongTermGains: number;

  // Family / dependents
  dependents: number;
  hasQualifyingChildren: boolean;

  // Charitable
  charitableCash: number;
  charitableNonCash: number;

  // Goals & preferences
  goals: string[];
  riskTolerance: 'conservative' | 'moderate' | 'aggressive' | null;
}

export type EligibilityStatus = 'eligible' | 'ineligible' | 'partially_eligible' | 'needs_more_info';

export interface RuleResult {
  status: EligibilityStatus;
  estimatedSavings: number | null;
  /** 0–1 — how certain the deterministic check is given the facts. */
  ruleCertainty: number;
  /** 0–100 — sort key for the roadmap. */
  priority: number;
  /** Structured "why" — exact predicates that fired. */
  eligibility: Record<string, unknown>;
  /** Constants and limits used in the calculation — surfaced in the audit log. */
  assumptions: Record<string, unknown>;
  /** Citation keys required to display this strategy. */
  requiredCitations: string[];
  /** Optional deadlines that should be turned into notifications. */
  deadlines?: Array<{ label: string; date: string }>;
  /** Free-text reason. Optional — the LLM expands this. */
  reason?: string;
}

export interface Strategy {
  key: string;
  name: string;
  category: 'retirement' | 'hsa' | 'investments' | 'charitable' | 'family' | 'business' | 'estate';
  description: string;
  taxYear: number;
  defaultCitations: string[];
  /**
   * Strategies in the same dedupGroup share an IRS limit (e.g. Trad + Roth IRA
   * share the §219(b) $7K cap). When computing aggregate savings, we pick the
   * highest-saving strategy per group instead of summing them.
   * Defaults to `key` (no dedup) if not set.
   */
  dedupGroup?: string;
  /** Pure function. Same inputs → same outputs. No I/O. */
  evaluate(facts: TaxpayerFacts): RuleResult;
}

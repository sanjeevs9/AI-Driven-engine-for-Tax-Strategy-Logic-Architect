/**
 * Builds TaxpayerFacts (rule-engine input) from the persisted profile + return.
 *
 * What we can observe from a 1040 alone:
 *   - wages (line 1a), AGI (line 11), taxable income (line 15), total tax (line 24)
 *   - filing status (checkbox row), tax year, basic dependent count (via profile)
 *
 * What we CAN'T observe from a 1040 alone but the rule engine needs:
 *   - whether the taxpayer has access to an employer 401(k) plan
 *   - existing 401(k) / IRA / HSA contributions
 *   - capital-gain harvest opportunities
 *
 * MVP heuristics (until a profile-editor UI ships):
 *   • `hasEmployer401k` and `coveredByEmployerPlan` are inferred from wages > 0
 *     (~70% of W-2 employees have plan access per BLS). This is what makes the
 *     401(k)-max and Traditional-IRA-phase-out strategies fire on a fresh upload.
 *     Wrong for ~30% of W-2 workers; the assumption is surfaced in every rule's
 *     `assumptions` block so the LLM narrates it visibly.
 *   • All current contributions default to $0. A user who's already contributing
 *     will see inflated headroom; for the demo this is acceptable.
 *
 * Anything still unobservable defaults to a neutral zero/false so rules
 * degrade to `ineligible` or `needs_more_info` rather than guessing.
 */
import { eq, desc } from 'drizzle-orm';
import { db } from '@/lib/db/client';
import { taxReturns, taxReturnLineItems, taxpayerProfiles } from '@/lib/db/schema';
import { marginalRateFor } from '@/lib/utils/marginal-rate';
import type { TaxpayerFacts } from '@/lib/rules/types';

/**
 * The "planning year" — the tax year we evaluate strategies *for*. Strategies
 * are forward-looking. Returns are historical. Default = 2025 (latest year we
 * have strategy rules + IRS limits configured).
 */
export const CURRENT_PLANNING_YEAR = 2025;

export async function buildFactsForProfile(profileId: string, taxYear?: number): Promise<TaxpayerFacts> {
  const [profile] = await db.select().from(taxpayerProfiles).where(eq(taxpayerProfiles.id, profileId));
  if (!profile) throw new Error('Profile not found');

  const [latestReturn] = await db
    .select()
    .from(taxReturns)
    .where(eq(taxReturns.profileId, profileId))
    .orderBy(desc(taxReturns.taxYear))
    .limit(1);

  // Always evaluate against the current planning year, not the return's historical year.
  const year = taxYear ?? CURRENT_PLANNING_YEAR;
  const items = latestReturn
    ? await db.select().from(taxReturnLineItems).where(eq(taxReturnLineItems.returnId, latestReturn.id))
    : [];
  const byCode = new Map(items.map((i) => [i.code, Number(i.value ?? 0)]));

  const filingStatus = (profile.filingStatus ?? 'single') as TaxpayerFacts['filingStatus'];
  const agi = Number(latestReturn?.agi ?? 0);
  const taxableIncome = Number(latestReturn?.taxableIncome ?? 0);
  const marginalRate = marginalRateFor(year, filingStatus, taxableIncome);

  const age = profile.dateOfBirth
    ? Math.floor((Date.now() - new Date(profile.dateOfBirth).getTime()) / (365.25 * 24 * 3600 * 1000))
    : 35;

  const wages = byCode.get('1040.line_1a') ?? 0;
  // In MVP single-document mode we have no W-2 box-12 data and no manual
  // override UI. Use a conservative heuristic so headline strategies still
  // produce a recommendation rather than silently returning "ineligible".
  //   - W-2 wages > 0 ⇒ assume the taxpayer has access to an employer plan
  //     (covers ~70% of US W-2 employees per BLS) and is contributing $0.
  //   - These show up in `assumptions` on every rule result, so the LLM
  //     narration must surface the assumption to the user.
  const hasW2Income = wages > 0;

  return {
    taxYear: year,
    filingStatus,
    age,
    state: profile.state ?? 'CA',

    wages,
    selfEmploymentIncome: byCode.get('1040.line_8') ?? 0,
    agi,
    modifiedAgi: agi, // refine with add-backs (foreign earned income, student loan interest) later
    taxableIncome,
    marginalRate,
    effectiveRate: Number(latestReturn?.effectiveRate ?? 0),

    hasEmployer401k: hasW2Income,
    employer401kMatchPct: null,
    current401kContribution: 0,
    traditionalIraContribution: 0,
    rothIraContribution: 0,
    coveredByEmployerPlan: hasW2Income,
    spouseCoveredByEmployerPlan: false,

    hasHdhp: profile.hasHdhp ?? false,
    hdhpCoverage: profile.hasHdhp ? 'self' : null,
    currentHsaContribution: 0,

    unrealizedLosses: 0,
    realizedShortTermGains: 0,
    realizedLongTermGains: 0,

    dependents: profile.dependents ?? 0,
    hasQualifyingChildren: (profile.dependents ?? 0) > 0,

    charitableCash: 0,
    charitableNonCash: 0,

    goals: profile.goals ?? [],
    riskTolerance: (profile.riskTolerance as TaxpayerFacts['riskTolerance']) ?? null,
  };
}

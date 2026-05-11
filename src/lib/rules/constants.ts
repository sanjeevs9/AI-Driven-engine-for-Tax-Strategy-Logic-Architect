/**
 * Year-indexed IRS limits. Update annually after IRS publishes inflation
 * adjustments (Rev. Proc. issuances).
 */
export interface YearLimits {
  iraContribution: { base: number; catchUp50: number };
  k401Contribution: { base: number; catchUp50: number; catchUp60to63: number };
  hsa: { self: number; family: number; catchUp55: number };

  /** Traditional IRA deduction phase-outs when covered by workplace plan. */
  iraDeductionPhaseOut: {
    single: { start: number; end: number };
    married_filing_jointly: { start: number; end: number };
    married_filing_separately: { start: number; end: number };
    head_of_household: { start: number; end: number };
    qualifying_surviving_spouse: { start: number; end: number };
  };
  /** Roth IRA MAGI phase-outs. */
  rothPhaseOut: {
    single: { start: number; end: number };
    married_filing_jointly: { start: number; end: number };
    married_filing_separately: { start: number; end: number };
    head_of_household: { start: number; end: number };
    qualifying_surviving_spouse: { start: number; end: number };
  };

  /** Saver's Credit AGI ceilings (50% / 20% / 10% tiers). */
  saversCredit: {
    single: { fifty: number; twenty: number; ten: number };
    married_filing_jointly: { fifty: number; twenty: number; ten: number };
    head_of_household: { fifty: number; twenty: number; ten: number };
  };
  capitalLossOrdinaryOffset: number; // $3,000 (§ 1211(b))
}

export const TAX_LIMITS: Record<number, YearLimits> = {
  2025: {
    iraContribution: { base: 7000, catchUp50: 1000 },
    k401Contribution: { base: 23500, catchUp50: 7500, catchUp60to63: 11250 },
    hsa: { self: 4300, family: 8550, catchUp55: 1000 },
    iraDeductionPhaseOut: {
      single: { start: 79000, end: 89000 },
      married_filing_jointly: { start: 126000, end: 146000 },
      married_filing_separately: { start: 0, end: 10000 },
      head_of_household: { start: 79000, end: 89000 },
      qualifying_surviving_spouse: { start: 126000, end: 146000 },
    },
    rothPhaseOut: {
      single: { start: 150000, end: 165000 },
      married_filing_jointly: { start: 236000, end: 246000 },
      married_filing_separately: { start: 0, end: 10000 },
      head_of_household: { start: 150000, end: 165000 },
      qualifying_surviving_spouse: { start: 236000, end: 246000 },
    },
    saversCredit: {
      single: { fifty: 23750, twenty: 25500, ten: 39500 },
      married_filing_jointly: { fifty: 47500, twenty: 51000, ten: 79000 },
      head_of_household: { fifty: 35625, twenty: 38250, ten: 59250 },
    },
    capitalLossOrdinaryOffset: 3000,
  },
  // 2026: copy-paste and update after IRS Rev. Proc. release.
};

export function limitsForYear(year: number): YearLimits {
  const l = TAX_LIMITS[year];
  if (!l) throw new Error(`No tax limits configured for ${year}`);
  return l;
}

/** Pro-rate within a phase-out window. Returns 1 below `start`, 0 above `end`. */
export function phaseOutFactor(agi: number, start: number, end: number): number {
  if (agi <= start) return 1;
  if (agi >= end) return 0;
  return 1 - (agi - start) / (end - start);
}

/**
 * Marginal rate lookup. Brackets pulled from 2025 Rev. Proc. 2024-40.
 * Update annually. Used as an input to deterministic strategies.
 */
export type FilingStatus =
  | 'single'
  | 'married_filing_jointly'
  | 'married_filing_separately'
  | 'head_of_household'
  | 'qualifying_surviving_spouse';

export interface Bracket {
  start: number;
  rate: number;
}

const BRACKETS_2025: Record<FilingStatus, Bracket[]> = {
  single: [
    { start: 0, rate: 0.10 },
    { start: 11925, rate: 0.12 },
    { start: 48475, rate: 0.22 },
    { start: 103350, rate: 0.24 },
    { start: 197300, rate: 0.32 },
    { start: 250525, rate: 0.35 },
    { start: 626350, rate: 0.37 },
  ],
  married_filing_jointly: [
    { start: 0, rate: 0.10 },
    { start: 23850, rate: 0.12 },
    { start: 96950, rate: 0.22 },
    { start: 206700, rate: 0.24 },
    { start: 394600, rate: 0.32 },
    { start: 501050, rate: 0.35 },
    { start: 751600, rate: 0.37 },
  ],
  married_filing_separately: [
    { start: 0, rate: 0.10 },
    { start: 11925, rate: 0.12 },
    { start: 48475, rate: 0.22 },
    { start: 103350, rate: 0.24 },
    { start: 197300, rate: 0.32 },
    { start: 250525, rate: 0.35 },
    { start: 375800, rate: 0.37 },
  ],
  head_of_household: [
    { start: 0, rate: 0.10 },
    { start: 17000, rate: 0.12 },
    { start: 64850, rate: 0.22 },
    { start: 103350, rate: 0.24 },
    { start: 197300, rate: 0.32 },
    { start: 250500, rate: 0.35 },
    { start: 626350, rate: 0.37 },
  ],
  qualifying_surviving_spouse: [
    { start: 0, rate: 0.10 },
    { start: 23850, rate: 0.12 },
    { start: 96950, rate: 0.22 },
    { start: 206700, rate: 0.24 },
    { start: 394600, rate: 0.32 },
    { start: 501050, rate: 0.35 },
    { start: 751600, rate: 0.37 },
  ],
};

const BRACKETS_2024: Record<FilingStatus, Bracket[]> = {
  single: [
    { start: 0, rate: 0.10 },
    { start: 11600, rate: 0.12 },
    { start: 47150, rate: 0.22 },
    { start: 100525, rate: 0.24 },
    { start: 191950, rate: 0.32 },
    { start: 243725, rate: 0.35 },
    { start: 609350, rate: 0.37 },
  ],
  married_filing_jointly: [
    { start: 0, rate: 0.10 },
    { start: 23200, rate: 0.12 },
    { start: 94300, rate: 0.22 },
    { start: 201050, rate: 0.24 },
    { start: 383900, rate: 0.32 },
    { start: 487450, rate: 0.35 },
    { start: 731200, rate: 0.37 },
  ],
  married_filing_separately: [
    { start: 0, rate: 0.10 },
    { start: 11600, rate: 0.12 },
    { start: 47150, rate: 0.22 },
    { start: 100525, rate: 0.24 },
    { start: 191950, rate: 0.32 },
    { start: 243725, rate: 0.35 },
    { start: 365600, rate: 0.37 },
  ],
  head_of_household: [
    { start: 0, rate: 0.10 },
    { start: 16550, rate: 0.12 },
    { start: 63100, rate: 0.22 },
    { start: 100500, rate: 0.24 },
    { start: 191950, rate: 0.32 },
    { start: 243700, rate: 0.35 },
    { start: 609350, rate: 0.37 },
  ],
  qualifying_surviving_spouse: [
    { start: 0, rate: 0.10 },
    { start: 23200, rate: 0.12 },
    { start: 94300, rate: 0.22 },
    { start: 201050, rate: 0.24 },
    { start: 383900, rate: 0.32 },
    { start: 487450, rate: 0.35 },
    { start: 731200, rate: 0.37 },
  ],
};

const TABLE: Record<number, Record<FilingStatus, Bracket[]>> = {
  2024: BRACKETS_2024,
  2025: BRACKETS_2025,
};

/**
 * Look up the marginal rate. Falls back to the nearest year we have if the
 * requested year is missing — avoids hard-erroring on a stale return.
 */
export function marginalRateFor(year: number, status: FilingStatus, taxableIncome: number): number {
  const brackets =
    TABLE[year]?.[status] ??
    TABLE[Math.max(...Object.keys(TABLE).map(Number).filter((y) => y <= year))]?.[status] ??
    TABLE[2025][status];
  if (!brackets) throw new Error(`No brackets for ${year} ${status}`);
  let rate = brackets[0].rate;
  for (const b of brackets) if (taxableIncome >= b.start) rate = b.rate;
  return rate;
}

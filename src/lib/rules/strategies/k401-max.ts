import type { Strategy } from '../types';
import { limitsForYear } from '../constants';

/**
 * Max out 401(k) elective deferrals.
 * Citations: IRC §402(g), IRC §414(v) (catch-up), IRS Pub 560, Form W-2 Box 12 Code D.
 */
export const max401kElectiveDeferral: Strategy = {
  key: 'max_401k_2025',
  name: 'Max out 401(k) elective deferrals',
  category: 'retirement',
  description:
    'Increase pre-tax 401(k) contributions up to the §402(g) limit (plus catch-up if eligible) to reduce taxable income.',
  taxYear: 2025,
  defaultCitations: ['IRC §402(g)', 'IRC §414(v)', 'Pub 560'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear).k401Contribution;

    if (!facts.hasEmployer401k) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 0,
        eligibility: { hasEmployer401k: false },
        assumptions: { limit: limits.base },
        requiredCitations: ['IRC §402(g)'],
        reason: 'No employer 401(k) plan reported.',
      };
    }

    let cap = limits.base;
    if (facts.age >= 60 && facts.age <= 63) cap += limits.catchUp60to63;
    else if (facts.age >= 50) cap += limits.catchUp50;

    const headroom = Math.max(0, cap - facts.current401kContribution);
    const savings = +(headroom * facts.marginalRate).toFixed(2);

    if (headroom === 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 10,
        eligibility: { alreadyMaxed: true, cap, current: facts.current401kContribution },
        assumptions: { cap, marginalRate: facts.marginalRate },
        requiredCitations: ['IRC §402(g)', 'IRC §414(v)'],
        reason: 'Already at the §402(g) limit for the year.',
      };
    }

    return {
      status: 'eligible',
      estimatedSavings: savings,
      ruleCertainty: 0.95,
      priority: Math.min(100, Math.round(50 + savings / 100)),
      eligibility: { hasEmployer401k: true, headroom, cap, current: facts.current401kContribution },
      assumptions: { cap, marginalRate: facts.marginalRate, ageBand: facts.age >= 50 ? '50+' : 'under_50' },
      requiredCitations: ['IRC §402(g)', 'IRC §414(v)'],
      deadlines: [{ label: 'Last paycheck of tax year', date: `${facts.taxYear}-12-31` }],
      reason: `Increase deferrals by $${headroom.toLocaleString()} to reach the §402(g) limit; saves ~$${savings.toLocaleString()} at your ${(facts.marginalRate * 100).toFixed(1)}% marginal rate.`,
    };
  },
};

import type { Strategy } from '../types';
import { limitsForYear, phaseOutFactor } from '../constants';

/**
 * Maximize Traditional IRA contribution with deduction phase-out awareness.
 * Citations: IRC §219(b), IRC §219(g), IRS Pub 590-A.
 */
export const maxTraditionalIra: Strategy = {
  key: 'max_traditional_ira_2025',
  name: 'Maximize deductible Traditional IRA',
  category: 'retirement',
  dedupGroup: 'ira_contribution',
  description:
    'Contribute up to the §219(b) limit to a Traditional IRA. Deduction phases out per §219(g) when covered by a workplace plan.',
  taxYear: 2025,
  defaultCitations: ['IRC §219(b)', 'IRC §219(g)', 'Pub 590-A'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear);
    const cap = limits.iraContribution.base + (facts.age >= 50 ? limits.iraContribution.catchUp50 : 0);
    const headroom = Math.max(0, cap - facts.traditionalIraContribution);

    const phaseOut = limits.iraDeductionPhaseOut[facts.filingStatus];
    const factor = facts.coveredByEmployerPlan
      ? phaseOutFactor(facts.modifiedAgi, phaseOut.start, phaseOut.end)
      : 1;

    const deductibleContribution = headroom * factor;
    const savings = +(deductibleContribution * facts.marginalRate).toFixed(2);

    if (headroom === 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 5,
        eligibility: { alreadyMaxed: true, cap },
        assumptions: { cap, deductibilityFactor: factor },
        requiredCitations: ['IRC §219(b)'],
        reason: 'Already at the §219(b) annual IRA contribution limit.',
      };
    }

    if (factor === 0) {
      return {
        status: 'partially_eligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 25,
        eligibility: { aboveFullPhaseOut: true, magi: facts.modifiedAgi, phaseOut },
        assumptions: { cap, deductibilityFactor: 0 },
        requiredCitations: ['IRC §219(g)', 'Pub 590-A'],
        reason: 'Above the §219(g) deduction phase-out — consider non-deductible contribution and Backdoor Roth.',
      };
    }

    return {
      status: 'eligible',
      estimatedSavings: savings,
      ruleCertainty: 0.95,
      priority: Math.min(100, Math.round(40 + savings / 50)),
      eligibility: {
        headroom,
        cap,
        deductibilityFactor: +factor.toFixed(4),
        coveredByEmployerPlan: facts.coveredByEmployerPlan,
        magi: facts.modifiedAgi,
        phaseOut,
      },
      assumptions: { cap, marginalRate: facts.marginalRate },
      requiredCitations: ['IRC §219(b)', 'IRC §219(g)', 'Pub 590-A'],
      deadlines: [{ label: 'Tax filing deadline', date: `${facts.taxYear + 1}-04-15` }],
      reason: `Contribute up to $${headroom.toLocaleString()}; ~${(factor * 100).toFixed(0)}% is currently deductible at your MAGI.`,
    };
  },
};

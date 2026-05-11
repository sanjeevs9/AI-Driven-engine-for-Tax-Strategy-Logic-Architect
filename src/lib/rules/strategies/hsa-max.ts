import type { Strategy } from '../types';
import { limitsForYear } from '../constants';

/**
 * Max out HSA contributions (only available with an HDHP).
 * Citations: IRC §223(b), IRS Pub 969.
 */
export const maxHsa: Strategy = {
  key: 'max_hsa_2025',
  name: 'Maximize HSA contributions',
  category: 'hsa',
  description:
    'Triple-tax-advantaged: deductible going in, tax-free growth, tax-free for qualified medical expenses. Only available with an HDHP.',
  taxYear: 2025,
  defaultCitations: ['IRC §223(b)', 'Pub 969'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear).hsa;

    if (!facts.hasHdhp || !facts.hdhpCoverage) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 0,
        eligibility: { hasHdhp: facts.hasHdhp, hdhpCoverage: facts.hdhpCoverage },
        assumptions: { limits },
        requiredCitations: ['IRC §223(c)'],
        reason: 'HSA requires HDHP enrollment per §223(c).',
      };
    }

    const base = facts.hdhpCoverage === 'family' ? limits.family : limits.self;
    const cap = base + (facts.age >= 55 ? limits.catchUp55 : 0);
    const headroom = Math.max(0, cap - facts.currentHsaContribution);
    // Federal income tax + FICA savings if payroll-deducted (~7.65% extra). Use 5% approximation for non-payroll.
    const savings = +(headroom * (facts.marginalRate + 0.05)).toFixed(2);

    if (headroom === 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 5,
        eligibility: { alreadyMaxed: true, cap },
        assumptions: { cap },
        requiredCitations: ['IRC §223(b)'],
        reason: 'Already at the §223(b) HSA limit.',
      };
    }

    return {
      status: 'eligible',
      estimatedSavings: savings,
      ruleCertainty: 0.95,
      priority: Math.min(100, Math.round(55 + savings / 100)),
      eligibility: { headroom, cap, coverage: facts.hdhpCoverage, age55Plus: facts.age >= 55 },
      assumptions: { cap, marginalRate: facts.marginalRate, ficaEstimate: 0.05 },
      requiredCitations: ['IRC §223(b)', 'Pub 969'],
      deadlines: [{ label: 'Tax filing deadline', date: `${facts.taxYear + 1}-04-15` }],
      reason: `Contribute up to $${headroom.toLocaleString()} more to your HSA; ~$${savings.toLocaleString()} in combined income + FICA savings if payroll-deducted.`,
    };
  },
};

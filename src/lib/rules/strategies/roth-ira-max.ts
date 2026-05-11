import type { Strategy } from '../types';
import { limitsForYear, phaseOutFactor } from '../constants';

/**
 * Maximize direct Roth IRA contribution.
 * Citations: IRC §408A(c)(3) MAGI phase-out, Pub 590-A.
 */
export const maxRothIra: Strategy = {
  key: 'max_roth_ira_2025',
  name: 'Maximize Roth IRA contribution',
  category: 'retirement',
  dedupGroup: 'ira_contribution',
  description:
    'Contribute up to the IRA limit to a Roth IRA. Phases out per §408A(c)(3) once MAGI exceeds the filing-status threshold.',
  taxYear: 2025,
  defaultCitations: ['IRC §408A(c)(3)', 'Pub 590-A'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear);
    const cap = limits.iraContribution.base + (facts.age >= 50 ? limits.iraContribution.catchUp50 : 0);
    const headroom = Math.max(0, cap - facts.rothIraContribution);
    const phaseOut = limits.rothPhaseOut[facts.filingStatus];
    const factor = phaseOutFactor(facts.modifiedAgi, phaseOut.start, phaseOut.end);

    if (factor === 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 20,
        eligibility: { aboveFullPhaseOut: true, magi: facts.modifiedAgi, phaseOut },
        assumptions: { cap },
        requiredCitations: ['IRC §408A(c)(3)', 'Pub 590-A'],
        reason: 'MAGI exceeds the §408A(c)(3) phase-out — direct Roth ineligible; consider Backdoor Roth.',
      };
    }

    const allowed = headroom * factor;
    // Roth contributions don't reduce current-year tax — set savings to 0 and
    // surface the rough future-value benefit only as an assumption, never as
    // a headline number in the UI.
    const futureBenefitProxy = +(allowed * 0.15).toFixed(2);

    return {
      status: factor < 1 ? 'partially_eligible' : 'eligible',
      estimatedSavings: 0,
      ruleCertainty: 0.9,
      priority: Math.min(100, Math.round(35 + allowed / 200)),
      eligibility: { allowed: +allowed.toFixed(2), factor: +factor.toFixed(4) },
      assumptions: { cap, futureBenefitProxy, futureBenefitMultiplier: 0.15 },
      requiredCitations: ['IRC §408A(c)(3)', 'Pub 590-A'],
      deadlines: [{ label: 'Tax filing deadline', date: `${facts.taxYear + 1}-04-15` }],
      reason: `You can contribute ~$${allowed.toFixed(0)} directly to a Roth IRA this year (no current-year tax deduction — future tax-free growth).`,
    };
  },
};

import type { Strategy } from '../types';
import { limitsForYear } from '../constants';

/**
 * Backdoor Roth IRA — non-deductible Traditional contribution + Roth conversion.
 * Pro-rata rule: §408(d)(2). Citations: IRC §408A(d)(3), Notice 2014-54, Pub 590-A.
 *
 * MVP scope: only flags eligibility; doesn't compute pro-rata tax on existing
 * pre-tax IRA balances (needs Form 8606 history). We mark `needs_more_info` if
 * the user has Traditional IRA balances > 0 elsewhere.
 */
export const backdoorRoth: Strategy = {
  key: 'backdoor_roth_2025',
  name: 'Backdoor Roth IRA',
  category: 'retirement',
  dedupGroup: 'ira_contribution',
  description:
    'When direct Roth is phased out, contribute non-deductible Traditional IRA then convert to Roth. Watch the pro-rata rule.',
  taxYear: 2025,
  defaultCitations: ['IRC §408A(d)(3)', 'IRC §408(d)(2)', 'Notice 2014-54', 'Pub 590-A'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear);
    const rothPhase = limits.rothPhaseOut[facts.filingStatus];
    const directRothBlocked = facts.modifiedAgi >= rothPhase.end;

    if (!directRothBlocked) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 10,
        eligibility: { directRothAvailable: true, magi: facts.modifiedAgi },
        assumptions: { rothPhase },
        requiredCitations: ['IRC §408A(c)(3)'],
        reason: 'Direct Roth contribution still available — backdoor unnecessary.',
      };
    }

    const cap = limits.iraContribution.base + (facts.age >= 50 ? limits.iraContribution.catchUp50 : 0);
    const headroom = Math.max(0, cap - facts.traditionalIraContribution - facts.rothIraContribution);

    // Pro-rata risk gating — we don't have IRA balances on file in MVP.
    return {
      status: 'needs_more_info',
      estimatedSavings: null,
      ruleCertainty: 0.7,
      priority: 60,
      eligibility: { directRothBlocked, headroom, cap },
      assumptions: { proRataCheckRequired: true, formsRequired: ['8606'] },
      requiredCitations: ['IRC §408A(d)(3)', 'IRC §408(d)(2)', 'Notice 2014-54'],
      deadlines: [{ label: 'Convert by year-end for current-year reporting', date: `${facts.taxYear}-12-31` }],
      reason:
        'Eligible structurally, but the §408(d)(2) pro-rata rule depends on existing pre-tax Traditional/SEP/SIMPLE IRA balances we have not yet collected.',
    };
  },
};

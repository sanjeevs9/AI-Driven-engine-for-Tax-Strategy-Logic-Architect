import type { Strategy } from '../types';
import { limitsForYear } from '../constants';

/**
 * Saver's Credit — non-refundable credit for low/middle-income retirement contributions.
 * Citations: IRC §25B, Form 8880.
 */
export const saversCredit: Strategy = {
  key: 'savers_credit_2025',
  name: "Claim the Saver's Credit",
  category: 'retirement',
  description:
    "Non-refundable credit of 10/20/50% of up to $2,000 ($4,000 MFJ) of retirement contributions, subject to §25B AGI tiers.",
  taxYear: 2025,
  defaultCitations: ['IRC §25B', 'Form 8880'],
  evaluate(facts) {
    const limits = limitsForYear(facts.taxYear).saversCredit;
    const tiers = facts.filingStatus === 'married_filing_jointly'
      ? limits.married_filing_jointly
      : facts.filingStatus === 'head_of_household'
        ? limits.head_of_household
        : limits.single;

    const agi = facts.agi;
    let rate = 0;
    if (agi <= tiers.fifty) rate = 0.5;
    else if (agi <= tiers.twenty) rate = 0.2;
    else if (agi <= tiers.ten) rate = 0.1;

    if (rate === 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 0,
        eligibility: { agi, tiers },
        assumptions: { tiers },
        requiredCitations: ['IRC §25B'],
        reason: 'AGI above §25B Saver\'s Credit ceiling.',
      };
    }

    const contributable =
      facts.current401kContribution + facts.traditionalIraContribution + facts.rothIraContribution;
    const maxBase = facts.filingStatus === 'married_filing_jointly' ? 4000 : 2000;
    const eligibleBase = Math.min(contributable, maxBase);
    const credit = +(eligibleBase * rate).toFixed(2);

    return {
      status: 'eligible',
      estimatedSavings: credit,
      ruleCertainty: 0.95,
      priority: Math.min(100, Math.round(40 + credit / 20)),
      eligibility: { agi, tier: rate, eligibleBase, maxBase },
      assumptions: { tiers, maxBase },
      requiredCitations: ['IRC §25B', 'Form 8880'],
      reason: `You qualify for the ${(rate * 100).toFixed(0)}% tier — file Form 8880 to claim ~$${credit.toLocaleString()}.`,
    };
  },
};

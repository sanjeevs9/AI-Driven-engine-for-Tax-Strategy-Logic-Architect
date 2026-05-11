import type { Strategy } from '../types';
import { limitsForYear } from '../constants';

/**
 * Tax-loss harvesting — realize losses to offset gains and up to $3K ordinary.
 * Citations: IRC §1211(b), §1212(b), §1091 (wash-sale).
 */
export const taxLossHarvesting: Strategy = {
  key: 'tax_loss_harvesting_2025',
  name: 'Harvest investment losses',
  category: 'investments',
  description:
    'Sell positions at a loss to offset realized gains and up to $3,000 of ordinary income per §1211(b). Beware §1091 wash-sale rules.',
  taxYear: 2025,
  defaultCitations: ['IRC §1211(b)', 'IRC §1212(b)', 'IRC §1091'],
  evaluate(facts) {
    const ordinaryOffset = limitsForYear(facts.taxYear).capitalLossOrdinaryOffset;
    const losses = facts.unrealizedLosses;
    const stGains = facts.realizedShortTermGains;
    const ltGains = facts.realizedLongTermGains;

    if (losses <= 0) {
      return {
        status: 'ineligible',
        estimatedSavings: 0,
        ruleCertainty: 1,
        priority: 0,
        eligibility: { unrealizedLosses: 0 },
        assumptions: { ordinaryOffset },
        requiredCitations: ['IRC §1211(b)'],
        reason: 'No unrealized investment losses reported.',
      };
    }

    // Short-term losses first vs short-term gains (taxed at ordinary), then long-term, then $3K ordinary.
    const stOffset = Math.min(losses, stGains);
    let remaining = losses - stOffset;
    const ltOffset = Math.min(remaining, ltGains);
    remaining -= ltOffset;
    const ordinaryOffsetUsed = Math.min(remaining, ordinaryOffset);
    const carryforward = remaining - ordinaryOffsetUsed;

    const ltRate = 0.15; // simplification — LT cap gains rate (could refine by AGI bracket)
    const savings = +(
      stOffset * facts.marginalRate +
      ltOffset * ltRate +
      ordinaryOffsetUsed * facts.marginalRate
    ).toFixed(2);

    return {
      status: 'eligible',
      estimatedSavings: savings,
      ruleCertainty: 0.85,
      priority: Math.min(100, Math.round(45 + savings / 100)),
      eligibility: { stOffset, ltOffset, ordinaryOffsetUsed, carryforward },
      assumptions: { ordinaryOffset, ltRate, washSaleWindowDays: 30 },
      requiredCitations: ['IRC §1211(b)', 'IRC §1212(b)', 'IRC §1091'],
      deadlines: [{ label: 'Settle trades by year-end', date: `${facts.taxYear}-12-31` }],
      reason: `Realize up to $${losses.toLocaleString()} in losses; estimated tax savings ~$${savings.toLocaleString()}. Watch the §1091 wash-sale 30-day window.`,
    };
  },
};

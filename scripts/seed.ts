/**
 * Seeds the strategy registry rows + a handful of vendors with embeddings.
 * Run after `pnpm db:push` and before exercising the API.
 */
import { config } from 'dotenv';
import { db } from '../src/lib/db/client';
import { strategies, vendors } from '../src/lib/db/schema';
import { STRATEGY_REGISTRY } from '../src/lib/rules/registry';
import { embedText } from '../src/lib/ai/gateway';

config({ path: '.env.local' });
config({ path: '.env' });

async function seedStrategies() {
  for (const s of STRATEGY_REGISTRY) {
    await db
      .insert(strategies)
      .values({
        key: s.key,
        name: s.name,
        category: s.category,
        description: s.description,
        defaultCitations: s.defaultCitations,
        taxYear: s.taxYear,
        dedupGroup: s.dedupGroup ?? null,
      })
      .onConflictDoUpdate({
        target: strategies.key,
        set: { dedupGroup: s.dedupGroup ?? null, category: s.category, name: s.name },
      });
  }
  console.log(`✓ seeded ${STRATEGY_REGISTRY.length} strategies`);
}

const VENDORS = [
  {
    name: 'Fidelity HSA',
    category: 'hsa_provider',
    description: 'No-fee HSA with investment options from $1; ideal for long-term triple-tax-advantaged growth.',
    url: 'https://www.fidelity.com/go/hsa/why-hsa',
    pricingModel: 'no monthly fee',
    tags: ['hsa', 'low_fee', 'invest'],
    rating: '4.8',
  },
  {
    name: 'Lively HSA',
    category: 'hsa_provider',
    description: 'Modern HSA with Schwab brokerage integration; clean UX and FDIC-insured cash.',
    url: 'https://livelyme.com',
    pricingModel: 'no monthly fee for individuals',
    tags: ['hsa', 'modern', 'invest'],
    rating: '4.7',
  },
  {
    name: 'Wealthfront',
    category: 'robo_advisor',
    description: 'Automated investing with tax-loss harvesting and direct indexing for higher balances.',
    url: 'https://www.wealthfront.com',
    pricingModel: '0.25% AUM',
    tags: ['tlh', 'direct_indexing', 'automation'],
    rating: '4.6',
  },
  {
    name: 'Betterment',
    category: 'robo_advisor',
    description: 'Robo-advisor with goal-based portfolios and tax-coordinated multi-account allocation.',
    url: 'https://www.betterment.com',
    pricingModel: '0.25% AUM',
    tags: ['tlh', 'goal_based'],
    rating: '4.5',
  },
];

async function seedVendors() {
  for (const v of VENDORS) {
    const embedding = await embedText(`${v.name}. ${v.description}. tags: ${v.tags.join(', ')}`);
    await db
      .insert(vendors)
      .values({ ...v, states: [], embedding })
      .onConflictDoNothing();
  }
  console.log(`✓ seeded ${VENDORS.length} vendors`);
}

(async () => {
  await seedStrategies();
  await seedVendors();
  process.exit(0);
})().catch((e) => {
  console.error(e);
  process.exit(1);
});

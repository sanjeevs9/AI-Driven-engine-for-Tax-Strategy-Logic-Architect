/**
 * End-to-end pipeline test, bypassing HTTP.
 *
 * Drives the same code the API routes call:
 *   1. Sign up a fresh test user.
 *   2. Parse + persist the sample 1040.
 *   3. Build facts + evaluate rules.
 *   4. Run the full retrieve → narrate → cite pipeline.
 *   5. Report what succeeded and what failed at each step.
 *
 * Run with:  pnpm tsx --env-file=.env.local scripts/e2e-test.ts
 */
import { readFileSync } from 'node:fs';
import path from 'node:path';
import bcrypt from 'bcryptjs';
import { eq } from 'drizzle-orm';

import { db } from '../src/lib/db/client';
import { users, taxReturns, taxReturnLineItems, recommendations, irsChunks } from '../src/lib/db/schema';
import { parseForm1040Pdf } from '../src/lib/parsing/form1040';
import { saveParsedReturn, upsertProfile, getProfileByUserId } from '../src/lib/services/taxpayer';
import { buildFactsForProfile } from '../src/lib/services/facts-builder';
import { evaluateAll } from '../src/lib/rules/engine';
import { generateRoadmap } from '../src/lib/services/roadmap';

const TEST_EMAIL = `e2e-${Date.now()}@test.local`;
const TEST_PASSWORD = 'test-password-12345';
const PDF_PATH = path.resolve('test-pdfs/sample-1040.pdf');

const ok = (msg: string) => console.log(`  ✓ ${msg}`);
const bad = (msg: string) => console.log(`  ✗ ${msg}`);

async function step<T>(name: string, fn: () => Promise<T>): Promise<T | null> {
  console.log(`\n▸ ${name}`);
  try {
    const t = Date.now();
    const out = await fn();
    console.log(`  (${Date.now() - t}ms)`);
    return out;
  } catch (e) {
    bad(`FAILED: ${(e as Error).message}`);
    if (process.env.VERBOSE === '1') console.error((e as Error).stack);
    return null;
  }
}

async function main() {
  console.log('═══ E2E PIPELINE TEST ═══');
  console.log(`PDF: ${PDF_PATH}`);
  console.log(`Test user: ${TEST_EMAIL}\n`);

  // -------- 0. Preconditions --------
  const corpusCount = await db.$count(irsChunks);
  if (corpusCount === 0) {
    bad('FATAL: irs_chunks is empty. Run `pnpm seed:corpus` first.');
    process.exit(1);
  }
  ok(`corpus ready: ${corpusCount} chunks`);

  // -------- 1. Sign up --------
  const user = await step('1. Sign up', async () => {
    const passwordHash = await bcrypt.hash(TEST_PASSWORD, 12);
    const [u] = await db
      .insert(users)
      .values({ email: TEST_EMAIL, passwordHash })
      .returning();
    ok(`user created  id=${u.id}  email=${u.email}`);
    return u;
  });
  if (!user) return;

  // -------- 2. Create profile (no return yet) --------
  await step('2. Create profile', async () => {
    const p = await upsertProfile({ userId: user.id, filingStatus: 'single' });
    ok(`profile created  id=${p.id}`);
    return p;
  });

  // -------- 3. Parse PDF --------
  const parsed = await step('3. Parse PDF', async () => {
    const buf = readFileSync(PDF_PATH);
    const r = await parseForm1040Pdf(buf);
    ok(`parsed  year=${r.taxYear}  filing=${r.filingStatus}  lineItems=${r.lineItems.length}`);
    ok(`confidence=${r.parsingConfidence}  needsReview=${r.needsReview}  model=${r.parsingModel}`);
    const headlines = ['1040.line_11', '1040.line_15', '1040.line_24'];
    for (const code of headlines) {
      const li = r.lineItems.find((l) => l.code === code);
      const v = li?.value;
      if (v == null) bad(`  headline ${code} = MISSING`);
      else ok(`  headline ${code} = $${v.toLocaleString()}`);
    }
    return r;
  });
  if (!parsed) return;

  // -------- 4. Persist return (twice — proves upsert works) --------
  const profile = await getProfileByUserId(user.id);
  if (!profile) {
    bad('profile missing after upsert');
    return;
  }
  const buf = readFileSync(PDF_PATH);
  const firstRet = await step('4a. Save return (first time)', async () => {
    const row = await saveParsedReturn({ profileId: profile.id, pdfBuffer: buf, parsed });
    ok(`return saved  id=${row.id}  agi=$${Number(row.agi).toLocaleString()}  taxableIncome=$${Number(row.taxableIncome).toLocaleString()}  totalTax=$${Number(row.totalTax).toLocaleString()}`);
    return row;
  });
  if (!firstRet) return;

  const secondRet = await step('4b. Save return AGAIN (upsert test)', async () => {
    const row = await saveParsedReturn({ profileId: profile.id, pdfBuffer: buf, parsed });
    if (row.id === firstRet.id) ok(`upsert kept same return id (${row.id})`);
    else bad(`upsert produced new id ${row.id} (expected ${firstRet.id})`);
    return row;
  });
  if (!secondRet) return;

  // Confirm only ONE return + ONE set of line items still exists
  await step('4c. Verify single row after upsert', async () => {
    const rows = await db.select().from(taxReturns).where(eq(taxReturns.profileId, profile.id));
    const items = await db.select().from(taxReturnLineItems).where(eq(taxReturnLineItems.returnId, firstRet.id));
    if (rows.length !== 1) bad(`expected 1 tax_return row, got ${rows.length}`);
    else ok(`exactly 1 tax_return row exists`);
    if (items.length !== parsed.lineItems.length) bad(`line items: have ${items.length}, expected ${parsed.lineItems.length}`);
    else ok(`exactly ${items.length} line items (no duplicates from upsert)`);
  });

  // -------- 5. Build facts --------
  const facts = await step('5. Build facts', async () => {
    const f = await buildFactsForProfile(profile.id);
    ok(`taxYear=${f.taxYear}  agi=$${f.agi.toLocaleString()}  taxable=$${f.taxableIncome.toLocaleString()}  marginalRate=${(f.marginalRate * 100).toFixed(1)}%  filing=${f.filingStatus}`);
    if (f.taxYear !== 2025) bad(`  facts.taxYear should be 2025 (planning year), got ${f.taxYear}`);
    return f;
  });
  if (!facts) return;

  // -------- 6. Rule engine --------
  const engine = await step('6. Rule engine', async () => {
    const out = evaluateAll(facts);
    const eligible = out.results.filter((r) => r.result.status === 'eligible');
    const needsInfo = out.results.filter((r) => r.result.status === 'needs_more_info');
    const ineligible = out.results.filter((r) => r.result.status === 'ineligible');
    ok(`evaluated ${out.results.length} strategies`);
    ok(`  eligible:        ${eligible.length}  ${eligible.map((e) => e.strategy.key).join(', ')}`);
    ok(`  needs_more_info: ${needsInfo.length}  ${needsInfo.map((e) => e.strategy.key).join(', ')}`);
    ok(`  ineligible:      ${ineligible.length}  ${ineligible.map((e) => e.strategy.key).join(', ')}`);
    if (eligible.length === 0 && needsInfo.length === 0) bad('  NO eligible strategies — pipeline below will produce empty roadmap');
    return out;
  });
  if (!engine) return;

  // -------- 7. Full roadmap (retrieve + narrate + persist) --------
  const roadmap = await step('7. Generate roadmap (RAG + LLM)', async () => {
    const r = await generateRoadmap({ profileId: profile.id, facts });
    ok(`headline: "${r.roadmap.headline}"`);
    ok(`quarters: ${r.roadmap.quarters.length}`);
    ok(`long-term: ${r.roadmap.longTerm.length}`);
    ok(`recommendations persisted: ${r.recommendations.length}`);
    for (const rec of r.recommendations) {
      ok(`  • ${rec.name}`);
      ok(`      status=${rec.status}  savings=$${(rec.estimatedSavings ?? 0).toLocaleString()}  confidence=${(rec.confidence * 100).toFixed(0)}%`);
      ok(`      citations: ${rec.citations.map((c) => c.key).join(', ')}`);
    }
    return r;
  });

  // -------- 8. Verify DB state --------
  await step('8. Verify final DB state', async () => {
    const recs = await db
      .select()
      .from(recommendations)
      .where(eq(recommendations.profileId, profile.id));
    ok(`recommendations in DB: ${recs.length}`);
    if (roadmap && recs.length !== roadmap.recommendations.length) {
      bad(`mismatch: roadmap returned ${roadmap.recommendations.length}, DB has ${recs.length}`);
    }
  });

  console.log('\n═══ E2E TEST COMPLETE ═══');
  console.log(`Test user left in DB: ${TEST_EMAIL} (id=${user.id})`);
  console.log('Drop them later with:  DELETE FROM users WHERE email LIKE \'e2e-%\';\n');
}

main()
  .then(() => process.exit(0))
  .catch((e) => {
    console.error('\n╳ FATAL:', e);
    process.exit(1);
  });

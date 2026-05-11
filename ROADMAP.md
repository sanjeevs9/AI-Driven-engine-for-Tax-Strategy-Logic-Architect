# Implementation Roadmap

Step-by-step plan from empty repo → MVP launch, with a v2 outlook.

---

## Week 0 — Foundation (you are here)

Already laid down in this scaffold:
- `package.json`, `tsconfig.json`, `next.config.ts`, `tailwind.config.ts`
- Docker Compose with `pgvector/pgvector:pg16` + `init.sql` (vector, pg_trgm, pgcrypto)
- Drizzle schema, migrations config, db client
- AI Gateway client + Zod schemas + anti-hallucination prompts
- RAG: chunker, ingestion, hybrid retriever
- Rule engine + 7 starter strategies
- Form 1040 regex+LLM parser
- Services: taxpayer, roadmap, notifications, vendors, facts-builder
- API routes: auth, upload, roadmap, ingest, notifications, vendors
- Dashboard: overview, upload, roadmap, notifications, vendors, signin
- ARCHITECTURE.md, ROADMAP.md, README.md

### Bootstrap commands

```bash
pnpm install
cp .env.example .env.local
# Fill in: DATABASE_URL, AI_GATEWAY_API_KEY (or OPENAI_API_KEY),
#         ENCRYPTION_KEY ($(openssl rand -hex 32)), JWT_SECRET, ADMIN_INGEST_TOKEN
docker compose up -d
pnpm db:push          # apply schema
pnpm db:seed          # seed strategies + vendors
pnpm dev
```

---

## Week 1 — Make the demo work end-to-end

| Day | Task                                                                                  |
|-----|---------------------------------------------------------------------------------------|
| 1   | Verify Docker `vector` + `pg_trgm` + HNSW index creation locally                       |
| 1   | `pnpm db:push` then `pnpm db:seed` — confirm 7 strategies + 4 vendors                  |
| 2   | Drop 3–5 real IRS publications into `corpus/` (Pub 590-A, 590-B, 969, 560, IRC §219)   |
| 2   | Run `pnpm ingest:irs`; eyeball chunk counts and a sample retrieval                     |
| 3   | Sample 1040 PDF dropped into `/upload`; ensure regex headline hit                      |
| 3   | If regex misses, watch the LLM fallback path; tune `LINE_DEFS` regex                   |
| 4   | Generate a roadmap end-to-end for a synthetic profile                                  |
| 4   | Verify citation rejection works — temporarily corrupt a chunk id and confirm rec drops |
| 5   | Add an "edit profile" page to capture: `hasEmployer401k`, contribution amounts, etc.   |

**Exit criterion:** sign up → upload 1040 → see ≥3 recommendations with high-confidence citations.

---

## Week 2 — Productionize parsing + facts

- **Refactor the 1040 parser** to also handle Schedule 1/3 line items (additional retirement contributions, education credits, etc.).
- Add a manual line-item override UI on the upload page (let users fix anything the parser got wrong; persist with `source = 'manual'`).
- Expand `facts-builder` to read W-2 box 12 codes (D = 401k), Schedule 1 deductions, Form 8889 (HSA contributions) when uploaded.
- Add **Form 8606 basis tracking** so the Backdoor Roth rule can graduate from `needs_more_info` to a real number.
- Unit tests on every rule. Snapshot tests on three synthetic taxpayer fixtures.

**Exit criterion:** facts auto-populate from uploaded forms without an edit-profile detour.

---

## Week 3 — RAG quality + observability

- Bring up the corpus to ~30 documents covering the strategy registry.
- Add a **re-ranker pass**: top-20 from RRF → LLM judge scores 0–5 → top-6 for narration. Track lift on a held-out eval set.
- Build an internal `/admin/retrievals` page reading from `audit_log` — surface low-confidence calls.
- Add Langfuse (or AI Gateway native tracing) on every `generateObject` call.

**Exit criterion:** average grounded-citation count ≥ 2 per recommendation; `recommendation_rejected` rate < 5%.

---

## Week 4 — Notifications + vendors

- Vercel Queues or Inngest cron that fans out notifications when `triggerAt <= now()`.
- Channels: in-app first; email behind a feature flag.
- Expand vendor catalog (~30 entries across 5 categories) and embed.
- Add a "request CPA introduction" flow that converts vendor pick → audit-logged outreach record.

**Exit criterion:** scheduled 30/7-day deadline reminders deliver reliably; vendor click-throughs tracked.

---

## Week 5 — Auth + multi-user

- Swap MVP auth for **Auth.js** with Google + magic-link.
- Add row-level scoping: every query that touches taxpayer data uses a `db.with(profileId=...)` helper that asserts `profile.userId === session.sub`.
- Introduce **CPA / advisor role** with read-only access to invited clients.

**Exit criterion:** two-user multi-tenant test passes; advisor can read but not edit client.

---

## Week 6 — Conversational layer (the *narrow* kind)

- Add `/chat` route that accepts a question + grounds it with `retrieve(query, citationFilter: profile-relevant-strategies)`.
- Same anti-hallucination wall: citations not in `<context>` are stripped.
- No actions; chat is read-only.

**Exit criterion:** chat answers reference at least one IRS citation 100% of the time, and hallucination spot-check error rate < 2%.

---

## Week 7 — Compliance + security hardening

- Move `ENCRYPTION_KEY` behind Vercel-encrypted env vars; rotate quarterly.
- Add **rate limits** on `/api/upload` and `/api/roadmap` (Vercel KV-equivalent via Upstash).
- Run an internal pen-test pass: SSRF in PDF URL fetches, XSS in line-item labels, IDOR on `/api/notifications`.
- Add a clear **disclaimer**: this is not tax advice, recommendations are informational, see a tax professional.

**Exit criterion:** internal security review signed off.

---

## Week 8 — Launch

- Deploy to Vercel (Fluid Compute).
- Smoke-test on 5 friendly users with real 1040s.
- Publish a public sandbox with one synthetic taxpayer.

---

## v2 outlook

- **State tax**: add California, New York, Massachusetts rules. State-specific citation key conventions.
- **Estimated quarterlies**: §6654 safe-harbor calculator for self-employed users.
- **Estate planning**: §2010 unified credit + gift exclusion utilization.
- **Direct-indexing TLH partner integration** (Wealthfront / Frec).
- **Continuous monitoring**: ingest user's brokerage statements via Plaid; surface harvesting opportunities throughout the year, not just December.
- **Advisor tier**: bulk roadmap generation, white-label CSV export, audit pack.

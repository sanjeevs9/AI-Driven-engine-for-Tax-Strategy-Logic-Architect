# AI Tax Strategy — System Architecture

> A deterministic-first, citation-grounded tax strategy platform.
> The LLM **narrates** — it does **not** decide.

---

## 1. System overview

```
                         ┌───────────────────────────┐
                         │  Next.js 15 (App Router)  │
                         │  • /dashboard             │
                         │  • /upload                │
                         │  • /roadmap               │
                         │  • /notifications         │
                         │  • /vendors               │
                         └────────────┬──────────────┘
                                      │
                ┌─────────────────────┼─────────────────────────────┐
                ▼                     ▼                             ▼
        ┌──────────────┐      ┌──────────────┐             ┌──────────────┐
        │ /api/upload  │      │ /api/roadmap │             │ /api/ingest  │
        │ (PDF parse)  │      │ (orchestrate)│             │ (admin)      │
        └──────┬───────┘      └──────┬───────┘             └──────┬───────┘
               │                     │                             │
               ▼                     ▼                             ▼
        ┌──────────────┐    ┌────────────────────┐         ┌────────────────┐
        │ parsing/     │    │ services/roadmap   │         │ rag/ingest     │
        │  form1040    │    │  ▶ rules/engine    │         │  ▶ chunker     │
        │  regex→LLM   │    │  ▶ rag/retriever   │         │  ▶ embed       │
        └──────┬───────┘    │  ▶ ai/narration    │         │  ▶ upsert      │
               │            │  ▶ persist+audit   │         └────────┬───────┘
               ▼            └──────┬─────────────┘                  │
        ┌──────────────┐           │                                 │
        │ taxpayer     │           ▼                                 ▼
        │  service     │   ┌─────────────────────────────────────────────┐
        │ (encrypted   │   │  Postgres 16 + pgvector + pg_trgm           │
        │  PII at rest)│◀──┤  • users, taxpayer_profiles, tax_returns    │
        └──────────────┘   │  • irs_documents, irs_chunks (HNSW vector)  │
                           │  • strategies, recommendations, citations   │
                           │  • notifications, vendors, audit_log        │
                           └─────────────────────────────────────────────┘
                                            │
                                            ▼
                              ┌──────────────────────────────────┐
                              │   Vercel AI Gateway (or direct)  │
                              │   • openai/gpt-4o                │ (reasoning)
                              │   • openai/gpt-4o-mini           │ (parsing)
                              │   • openai/text-embedding-3-small│ (embedding, 1536-d)
                              └──────────────────────────────────┘
```

### Hard separation of concerns

| Layer            | Owns                                                                 | Does NOT                          |
|------------------|----------------------------------------------------------------------|-----------------------------------|
| `lib/rules`      | Eligibility, savings math, IRS citation keys                          | Call any LLM or DB                |
| `lib/rag`        | Chunking, embedding, hybrid retrieval, citation surfacing            | Make recommendations              |
| `lib/ai`         | LLM calls bounded by Zod schemas, anti-hallucination prompts          | Decide eligibility                |
| `lib/services`   | Orchestration: combines rules + RAG + AI + persistence + audit       | Contain tax logic                 |
| `lib/services/facts-builder` | Converts a parsed 1040 → `TaxpayerFacts`. Inferred fields surfaced as `assumptions` | Decide eligibility |
| `lib/parsing`    | PDF → typed line items                                                | Persist anything                  |
| `lib/security`   | Auth, encryption, PII masking                                        | Business logic                    |
| `app/api/*`      | Validation + auth + thin call into a service                          | Tax math, prompts, retrieval      |
| `app/(dashboard)`| UI                                                                    | Anything other than display       |

---

## 2. Database schema

See `src/lib/db/schema.ts`. Highlights:

| Table                          | Purpose                                                              |
|--------------------------------|----------------------------------------------------------------------|
| `users`                        | bcrypt-hashed credentials                                            |
| `taxpayer_profiles`            | Demographics, goals; PII columns AES-GCM-encrypted at rest            |
| `tax_returns`                  | One per (profile, tax_year); headline numbers + raw OCR text         |
| `tax_return_line_items`        | Canonical line codes (`1040.line_11`, …) with confidence + source     |
| `irs_documents`                | RAG corpus parents (Pub 590-A, IRC §219, …)                           |
| `irs_chunks`                   | 1536-d HNSW vectors + trigram GIN index for **hybrid retrieval**      |
| `strategies`                   | Registry mirror — one row per rule in `lib/rules/strategies/*`        |
| `recommendations`              | Engine output narrated by the LLM; carries 3-factor confidence        |
| `recommendation_citations`     | M:N from recommendation → IRS chunk (excerpt cached for UI)           |
| `notifications`                | Scheduled deadlines + opportunity nudges                              |
| `vendors`                      | Embedded marketplace with deterministic category/state filter         |
| `audit_log`                    | Append-only; LLM calls store `request_hash` for full reproducibility |

Extensions: `vector`, `pg_trgm`, `pgcrypto`.

---

## 3. Backend API

| Method | Path                  | Purpose                                                   |
|--------|-----------------------|-----------------------------------------------------------|
| POST   | `/api/auth/signin`    | Signup / signin (MVP: JWT cookie via `jose`)              |
| POST   | `/api/upload`         | Multipart PDF upload, parse, persist line items           |
| POST   | `/api/roadmap`        | Run rules → retrieve → narrate → compose roadmap          |
| POST   | `/api/ingest`         | Admin-only: ingest an IRS document into the corpus        |
| GET    | `/api/notifications`  | Due + upcoming list for current user                      |
| POST   | `/api/vendors`        | Hard-filter + vector rank within a category               |

All routes:
- Require `requireSession()` except `/api/ingest` (admin token).
- Validate input with Zod.
- Write to `audit_log` on every privileged action.

---

## 4. RAG pipeline

**Why hybrid retrieval?** Tax language mixes semantic concepts (`"backdoor Roth"`) with literal IRS code references (`§408A(d)(3)`). We use:

1. **Vector recall** — pgvector HNSW over 1536-d OpenAI `text-embedding-3-small`. Cosine via `<=>`. (The `vector` column dimension is configurable; swap to `text-embedding-3-large` and 3072-d if you want maximum recall at higher cost — change `MODEL_EMBEDDING` env + bump the schema's `dimensions` to 3072 and re-ingest.)
2. **Lexical recall** — `pg_trgm` similarity with the same query string.
3. **Reciprocal Rank Fusion** — `1 / (60 + rank)` summed per chunk.
4. **Citation filtering** — strategies declare `requiredCitations: string[]`; the retriever only ranks chunks whose `citation_key` is in that allowlist when a filter is supplied. This is the **primary anti-hallucination wall**.
5. **Grounded narration (structured)** — the LLM is given `<context id="…" citation="…">`. After generation we drop any returned `citationIds` that weren't in the context window. If zero citations remain, we **reject the recommendation** (logged as `recommendation_rejected`).
6. **Grounded narration (prose)** — separately, the rationale `summary` + `actionSteps` are regex-scanned for IRC / Pub / Form / Notice / Rev. Rul. tokens. A token is "grounded" only if it appears either as one of the supplied chunks' `citation_key` **or** anywhere in a chunk's body text. Any prose-mentioned citation outside that union → reject + audit log. This catches cases where the LLM cites correctly in the JSON `citationIds` field but invents an extra section in the narrative prose.

The retriever also produces a `retrievalConfidence` value blended into the final score (see §6).

### Ingestion (script: `scripts/ingest-irs.ts`)

```
raw text ─▶ splitIntoSections() ─▶ chunkSection(target≈450 tok, overlap≈60)
                                       │
                                       ▼
                            embedText(title + heading + content)
                                       │
                                       ▼
                       upsert irs_documents (sha256 dedupe)
                       insert irs_chunks (replace on update)
```

Idempotent: re-running with identical bytes is a no-op.

---

## 4b. Facts builder (1040 → TaxpayerFacts)

`lib/services/facts-builder.ts` is the single bridge between the parsed return and the rule engine. It reads:

- the latest `tax_returns` row for the profile (AGI, taxable income, marginal rate),
- joined `tax_return_line_items` (wages = `1040.line_1a`, SE income = `1040.line_8`),
- the `taxpayer_profiles` row (filing status, state, DOB → age, HDHP flag, goals).

Two facts we **cannot** read from a 1040 alone but the rule engine requires are inferred heuristically in MVP mode:

| Fact | Heuristic | Why |
|---|---|---|
| `hasEmployer401k` | `wages > 0` | ~70% of W-2 employees have plan access per BLS |
| `coveredByEmployerPlan` | `wages > 0` | Triggers the §219(g) Traditional IRA deduction phase-out |

Without these heuristics, every retirement strategy would return `ineligible` on a freshly uploaded 1040 (no employer plan reported). When a profile-editor UI ships, the heuristic is overridden by explicit values. The assumption is surfaced into each rule's `assumptions` block so it appears in the LLM-generated narration.

All other unobserved fields (current 401(k)/IRA/HSA contributions, unrealized losses) default to zero — strategies degrade to "you have full headroom" or `needs_more_info`, never to a fabricated number.

---

## 5. Rule engine design

Every strategy implements:

```ts
interface Strategy {
  key: string;                                     // stable id
  name: string;
  category: 'retirement' | 'hsa' | 'investments' | 'charitable' | ...;
  taxYear: number;                                 // year-indexed
  defaultCitations: string[];                      // IRS keys required for narration
  evaluate(facts: TaxpayerFacts): RuleResult;      // pure function
}
```

`evaluate` returns a `RuleResult` with status, estimated savings, `ruleCertainty`, `priority`, `eligibility` (the literal predicates that fired), `assumptions` (constants and limits used), and `requiredCitations`. The engine sorts results by priority and never touches I/O.

**Key invariant:** the LLM may not change a rule's `status`. It may only refuse to narrate it (returning `needsMoreInfo: true`).

**Empty-roadmap fallback:** if no recommendations survive narration (empty corpus, every rec rejected for missing citations, or every strategy ineligible), the orchestrator short-circuits **before** calling the composer LLM and returns a hand-built "need more info" `Roadmap` shape. This avoids a Zod validation failure on `roadmapSchema.quarters.min(1)` and gives the UI a graceful state to render instead of a 500. The fallback is logged as `roadmap_empty_no_grounded_recos` with a reason code.

Sample strategies shipped in `lib/rules/strategies/`:
- `max_401k_2025` — §402(g) + §414(v) catch-up
- `max_traditional_ira_2025` — §219(b) + §219(g) phase-out
- `max_roth_ira_2025` — §408A(c)(3) phase-out
- `backdoor_roth_2025` — §408A(d)(3) + §408(d)(2) pro-rata gate
- `max_hsa_2025` — §223(b)
- `tax_loss_harvesting_2025` — §1211(b)/§1212(b)/§1091
- `savers_credit_2025` — §25B + Form 8880

### Note on per-strategy savings semantics

`estimatedSavings` always means **dollars of current-year federal tax reduced**. This matters because some strategies have value but produce zero current-year savings:

- **Roth IRA** returns `estimatedSavings: 0` regardless of contribution amount — Roth dollars go in post-tax, so the current-year tax bill doesn't move. The long-term value is surfaced separately as `assumptions.futureBenefitProxy` (≈ allowed × 0.15) so the UI can display it without conflating it with a tax saving.
- **Traditional IRA above the §219(g) phase-out** returns `estimatedSavings: 0` with `status: partially_eligible` — you can still contribute, but non-deductibly, so no current-year savings; the rec routes the user toward the Backdoor Roth strategy.

Adding a strategy = drop a file in `strategies/`, register it in `registry.ts`, and add at least one citation row in the corpus.

---

## 6. Confidence scoring

```
confidence = 0.55 * ruleCertainty
           + 0.25 * retrievalScore
           + 0.20 * llmConfidence
```

- `ruleCertainty` (0–1): how complete the deterministic predicate is given the inputs. A rule that *needs more info* drops this.
- `retrievalScore` (0–1): blended vector + trigram score averaged across top-k chunks.
- `llmConfidence` (0–1): self-reported in the structured output.

Labels: ≥0.8 high, ≥0.5 medium, else low. Low-confidence recommendations are still shown but never auto-promoted into the roadmap.

---

## 7. AI prompt templates

All in `src/lib/ai/prompts.ts`. Every prompt extends `ANTI_HALLUCINATION_PREAMBLE`:

> 1. Only use numeric values explicitly provided.
> 2. Only cite IRS sources that appear inside `<context>`.
> 3. Never produce filing advice that contradicts the deterministic `<rule_result>`.
> 4. If required information is missing, set `needsMoreInfo: true`.
> 5. All outputs MUST conform to the schema. No prose outside JSON.

Three prompts:

1. **`form1040ExtractionPrompt`** — used only when regex misses headline lines.
2. **`narrationPrompt`** — takes a `<rule_result>` + `<context>` and emits Zod-validated narration.
3. **`roadmapPrompt`** — composes a per-quarter plan from grounded recommendations.

All three are called via `generateObject` with a Zod schema (`form1040ExtractionSchema`, `narrationSchema`, `roadmapSchema`).

---

## 8. Example IRS document ingestion pipeline

```
$ cp irs-pub-590a.txt corpus/
# Header must be 5 key/value lines + ---
$ pnpm ingest:irs
✓ irs-pub-590a.txt → doc 9f2d… (42 chunks, skipped=false)
```

Or programmatic:

```ts
await ingestIrsDocument({
  source: 'irs_publication',
  citationKey: 'Pub 590-A',
  title: 'Contributions to IRAs',
  publishedYear: 2024,
  url: 'https://www.irs.gov/pub/irs-pdf/p590a.pdf',
  rawText: textExtractedFromPdf,
});
```

The pipeline:
1. Hashes the raw text. If the (citationKey, publishedYear, sha256) matches existing → no-op.
2. Sections → chunks (~450 tok, 60 tok overlap).
3. Embeds each chunk via `embedText` (AI Gateway).
4. Inserts chunks; HNSW index is maintained automatically.

---

## 9. Frontend dashboard structure

```
src/app/
├── layout.tsx
├── page.tsx                       — marketing landing
├── globals.css
├── signin/page.tsx                — auth (signup + signin)
├── api/
│   ├── auth/signin/route.ts
│   ├── upload/route.ts
│   ├── roadmap/route.ts
│   ├── ingest/route.ts
│   ├── notifications/route.ts
│   └── vendors/route.ts
└── (dashboard)/                   — route group with sidebar layout
    ├── layout.tsx
    ├── dashboard/page.tsx         — KPIs + top recs
    ├── upload/page.tsx            — drag-drop 1040, shows line items + confidence
    ├── roadmap/page.tsx           — quarters + recommendations + IRS citations
    ├── notifications/page.tsx     — due + upcoming
    └── vendors/page.tsx           — category-filtered vector search
```

UI primitives are pure Tailwind utility classes layered with a tiny set of component classes in `globals.css` (`.card`, `.btn-primary`, `.pill`). No design-system dependency for MVP — swap in shadcn/ui in v2.

---

## 10. Security model

- **PII at rest**: `first_name`, `last_name`, `ssn_last4` columns are AES-256-GCM with a 32-byte `ENCRYPTION_KEY`. Layout: `base64(iv ‖ ct ‖ tag)`.
- **PII in transit**: TLS only. Cookies are httpOnly + sameSite=lax + secure (non-dev).
- **Audit trail**: every `pii_accessed`, `llm_invocation`, `retrieval`, and `strategy_evaluated` action lands in `audit_log` with `request_hash` for replay.
- **Anti-hallucination wall**: hard citation allowlist + post-hoc citation filter + rejection of citation-less narrations. See `services/roadmap.ts`.
- **Input validation**: every API route validates with Zod before touching the DB.
- **File upload limits**: 8MB PDFs only; `runtime = 'nodejs'` for PDF parsing.
- **Secrets**: `.env.local` (gitignored). In prod, use Vercel env variables encrypted at rest. The AI Gateway key removes the need to ship raw provider keys.
- **Future**: row-level security (RLS) policies if/when we move to multi-tenant; KMS-managed key rotation; PII tokenization service.

---

## What this is NOT

- Not a chatbot. The chat surface is intentionally absent in v1.
- Not autonomous filing — we produce a strategy plan, not a return.
- Not a substitute for a CPA. The vendor recommender surfaces real CPAs for review.

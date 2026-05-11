# AI Tax Strategy

A deterministic-first, citation-grounded tax strategy MVP. Upload a 1040,
get a quarter-by-quarter Wealth Roadmap built from a rule engine and IRS
citations — not a chatbot.

## Why this is different

| Most "AI tax" tools | This codebase |
| ------------------- | ------------- |
| LLM decides eligibility | Pure deterministic rule engine decides; LLM only narrates |
| Citations hallucinated | Citations come from a hybrid retriever; un-grounded outputs are rejected |
| Free-form chat | Narrow APIs, schema-validated structured outputs |
| Single model dependency | AI Gateway with provider-agnostic `"provider/model"` strings |

See [ARCHITECTURE.md](./ARCHITECTURE.md) for the full design and
[ROADMAP.md](./ROADMAP.md) for the 8-week build plan.

## Stack

- **Frontend**: Next.js 15 App Router, React 19, Tailwind v3
- **Backend**: Node.js (Next.js Route Handlers, `runtime: 'nodejs'`)
- **DB**: PostgreSQL 16 + `pgvector` (HNSW) + `pg_trgm` (lexical recall)
- **ORM**: Drizzle + `postgres-js`
- **AI**: Vercel AI SDK v6 via AI Gateway when `AI_GATEWAY_API_KEY` is set, otherwise direct `@ai-sdk/openai`. Models: `openai/gpt-4o` (reasoning), `openai/gpt-4o-mini` (parsing), `openai/text-embedding-3-small` (1536-d embeddings — set `MODEL_EMBEDDING=openai/text-embedding-3-large` and bump the `irs_chunks.embedding` dimension to 3072 if you need higher recall)
- **Validation**: Zod (every LLM call goes through `generateObject` with a schema)

## Bootstrap

```bash
pnpm install
cp .env.example .env.local
# Fill in DATABASE_URL, AI_GATEWAY_API_KEY, ENCRYPTION_KEY ($(openssl rand -hex 32)),
#         JWT_SECRET, ADMIN_INGEST_TOKEN

docker compose up -d           # Postgres + pgvector + pg_trgm + pgcrypto
pnpm db:push                   # apply Drizzle schema
pnpm db:seed                   # seed strategies + sample vendors

# Drop IRS publications into ./corpus/ then:
pnpm ingest:irs

pnpm dev                       # → http://localhost:3000
```

## Repo map

```
src/
├── app/                 — Next.js routes (UI + /api)
├── lib/
│   ├── ai/              — Gateway, prompts, structured-output schemas
│   ├── audit/           — Append-only audit logger
│   ├── db/              — Drizzle schema + client + migrations
│   ├── parsing/         — Form 1040 regex-first + LLM-fallback parser
│   ├── rag/             — Chunker, ingester, hybrid retriever (RRF)
│   ├── rules/           — Deterministic strategies + engine + constants
│   ├── security/        — AES-GCM PII encryption, JWT auth
│   ├── services/        — Orchestration (roadmap, notifications, vendors)
│   └── utils/           — Confidence scoring, marginal-rate brackets
scripts/                 — db seed, IRS ingestion, SQL bootstrap
corpus/                  — drop IRS publication .txt files here
ARCHITECTURE.md
ROADMAP.md
```

## Anti-hallucination guarantees

1. **Rules decide, LLMs narrate.** Every recommendation comes from a pure function in `src/lib/rules/strategies/*` that returns `{ status, estimatedSavings, ruleCertainty, requiredCitations }`. The LLM cannot override `status`.
2. **Citations are allowlisted (structured).** The retriever filters chunks to `strategy.requiredCitations` before they reach the LLM. After generation, any returned citation id not in the context is **dropped**. If zero citations remain, the recommendation is **rejected** and logged.
3. **Citations are allowlisted (prose).** The rationale `summary` and `actionSteps` are regex-scanned for IRC / Pub / Form / Notice / Rev. Rul. tokens. A token is grounded only if it appears as one of the supplied chunks' `citation_key` *or* anywhere in a chunk's body. Any other prose mention → reject. This catches the LLM citing correctly in the JSON `citationIds` field but inventing extra sections in the narrative.
4. **Structured outputs only.** Every LLM call uses `generateObject` + Zod. Free-form text is never persisted.
5. **Audit replay.** Each LLM invocation writes `request_hash` to `audit_log`, so any past recommendation can be reproduced.

## What's intentionally missing (v1)

- No chatbot surface (added in week 6 of the roadmap, narrowly scoped).
- No state tax rules yet.
- No autonomous filing — this generates a strategy plan, not a return.

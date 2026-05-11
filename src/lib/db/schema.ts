/**
 * Database schema for the AI Tax Strategy Platform.
 *
 * Design principles:
 *  - Taxpayer financial data is encrypted at rest (ENCRYPTION_KEY).
 *  - Every AI/ML output is paired with citations + confidence and an audit row.
 *  - pgvector powers retrieval over IRS publications and the internal vendor catalog.
 *  - Strategies are computed by deterministic rules; the LLM only narrates them.
 */
import { sql } from 'drizzle-orm';
import {
  pgTable,
  serial,
  uuid,
  text,
  varchar,
  integer,
  numeric,
  boolean,
  timestamp,
  jsonb,
  index,
  vector,
  pgEnum,
  uniqueIndex,
  primaryKey,
} from 'drizzle-orm/pg-core';

/* ---------------------------------------------------------------------- */
/* Enums                                                                  */
/* ---------------------------------------------------------------------- */

export const filingStatusEnum = pgEnum('filing_status', [
  'single',
  'married_filing_jointly',
  'married_filing_separately',
  'head_of_household',
  'qualifying_surviving_spouse',
]);

export const strategyStatusEnum = pgEnum('strategy_status', [
  'eligible',
  'ineligible',
  'partially_eligible',
  'needs_more_info',
]);

export const docSourceEnum = pgEnum('doc_source', [
  'irs_publication',
  'internal_revenue_code',
  'treasury_regulation',
  'revenue_ruling',
  'form_instruction',
  'internal_note',
]);

export const notificationKindEnum = pgEnum('notification_kind', [
  'deadline',
  'opportunity',
  'rule_change',
  'document_request',
  'review_due',
]);

export const auditActionEnum = pgEnum('audit_action', [
  'pdf_uploaded',
  'pdf_parsed',
  'profile_updated',
  'strategy_evaluated',
  'roadmap_generated',
  'llm_invocation',
  'retrieval',
  'vendor_recommended',
  'pii_accessed',
  'auth',
]);

/* ---------------------------------------------------------------------- */
/* Identity                                                               */
/* ---------------------------------------------------------------------- */

export const users = pgTable('users', {
  id: uuid('id').primaryKey().defaultRandom(),
  email: varchar('email', { length: 256 }).notNull().unique(),
  passwordHash: text('password_hash').notNull(),
  displayName: varchar('display_name', { length: 256 }),
  createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  lastLoginAt: timestamp('last_login_at', { withTimezone: true }),
});

/* ---------------------------------------------------------------------- */
/* Taxpayer profile (1:1 with user for MVP; can become 1:N for advisors)  */
/* ---------------------------------------------------------------------- */

export const taxpayerProfiles = pgTable(
  'taxpayer_profiles',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    userId: uuid('user_id')
      .notNull()
      .references(() => users.id, { onDelete: 'cascade' }),

    // Encrypted PII (AES-GCM). Stored as base64(iv ‖ ciphertext ‖ tag).
    firstNameEnc: text('first_name_enc'),
    lastNameEnc: text('last_name_enc'),
    ssnLast4Enc: text('ssn_last4_enc'),

    filingStatus: filingStatusEnum('filing_status'),
    dependents: integer('dependents').default(0).notNull(),
    state: varchar('state', { length: 2 }),
    dateOfBirth: timestamp('date_of_birth'),
    occupation: varchar('occupation', { length: 256 }),

    // Free-form goals captured during onboarding ("retire by 55", "buy house").
    goals: jsonb('goals').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),

    riskTolerance: varchar('risk_tolerance', { length: 16 }), // conservative/moderate/aggressive
    employmentType: varchar('employment_type', { length: 32 }), // w2/self_employed/mixed
    hasHdhp: boolean('has_hdhp').default(false),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
    updatedAt: timestamp('updated_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [uniqueIndex('taxpayer_profiles_user_uq').on(t.userId)],
);

/* ---------------------------------------------------------------------- */
/* Tax returns + line items extracted from Form 1040 PDFs                 */
/* ---------------------------------------------------------------------- */

export const taxReturns = pgTable(
  'tax_returns',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => taxpayerProfiles.id, { onDelete: 'cascade' }),

    taxYear: integer('tax_year').notNull(),
    sourcePdfUrl: text('source_pdf_url'),
    sourcePdfHash: varchar('source_pdf_hash', { length: 128 }), // sha256 dedupe
    parsingConfidence: numeric('parsing_confidence', { precision: 4, scale: 3 }),
    parsingModel: varchar('parsing_model', { length: 64 }),
    rawText: text('raw_text'),

    // Headline numbers — typed for easy querying. Detail lines live in `taxReturnLineItems`.
    agi: numeric('agi', { precision: 14, scale: 2 }),
    taxableIncome: numeric('taxable_income', { precision: 14, scale: 2 }),
    totalTax: numeric('total_tax', { precision: 14, scale: 2 }),
    totalPayments: numeric('total_payments', { precision: 14, scale: 2 }),
    refundOrOwed: numeric('refund_or_owed', { precision: 14, scale: 2 }),
    marginalRate: numeric('marginal_rate', { precision: 5, scale: 4 }),
    effectiveRate: numeric('effective_rate', { precision: 5, scale: 4 }),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    uniqueIndex('tax_returns_profile_year_uq').on(t.profileId, t.taxYear),
    index('tax_returns_hash_idx').on(t.sourcePdfHash),
  ],
);

export const taxReturnLineItems = pgTable(
  'tax_return_line_items',
  {
    id: serial('id').primaryKey(),
    returnId: uuid('return_id')
      .notNull()
      .references(() => taxReturns.id, { onDelete: 'cascade' }),

    // Canonical key like "1040.line_1a" — see `src/lib/parsing/form1040.ts` for the catalog.
    code: varchar('code', { length: 64 }).notNull(),
    label: text('label').notNull(),
    value: numeric('value', { precision: 14, scale: 2 }),
    rawValue: text('raw_value'),
    confidence: numeric('confidence', { precision: 4, scale: 3 }),
    source: varchar('source', { length: 16 }).notNull(), // 'regex' | 'llm' | 'manual'
  },
  (t) => [index('line_items_return_code_idx').on(t.returnId, t.code)],
);

/* ---------------------------------------------------------------------- */
/* RAG corpus — IRS publications and internal knowledge                   */
/* ---------------------------------------------------------------------- */

export const irsDocuments = pgTable(
  'irs_documents',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    source: docSourceEnum('source').notNull(),
    title: text('title').notNull(),
    citationKey: varchar('citation_key', { length: 64 }).notNull(), // e.g. "Pub 590-A", "IRC §219"
    url: text('url'),
    publishedYear: integer('published_year'),
    effectiveDate: timestamp('effective_date'),
    ingestedAt: timestamp('ingested_at', { withTimezone: true }).defaultNow().notNull(),
    sha256: varchar('sha256', { length: 64 }),
  },
  (t) => [
    uniqueIndex('irs_documents_citation_uq').on(t.citationKey, t.publishedYear),
    index('irs_documents_source_idx').on(t.source),
  ],
);

export const irsChunks = pgTable(
  'irs_chunks',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    documentId: uuid('document_id')
      .notNull()
      .references(() => irsDocuments.id, { onDelete: 'cascade' }),

    section: varchar('section', { length: 64 }), // section anchor for citation, e.g. "219(b)"
    heading: text('heading'),
    content: text('content').notNull(),
    tokens: integer('tokens'),
    ordinal: integer('ordinal').notNull(), // position within the document

    // 3072-dim matches text-embedding-3-large; reduce if you use a smaller model.
    embedding: vector('embedding', { dimensions: 1536 }),
  },
  (t) => [
    index('irs_chunks_doc_ord_idx').on(t.documentId, t.ordinal),
    // Lexical fallback for hybrid retrieval. Built outside Drizzle for tsvector.
    index('irs_chunks_content_trgm_idx').using('gin', sql`${t.content} gin_trgm_ops`),
    // HNSW for cosine similarity — created via raw SQL migration since options aren't typed yet.
    index('irs_chunks_embedding_hnsw').using(
      'hnsw',
      sql`${t.embedding} vector_cosine_ops`,
    ),
  ],
);

/* ---------------------------------------------------------------------- */
/* Deterministic strategies + AI-narrated recommendations                 */
/* ---------------------------------------------------------------------- */

export const strategies = pgTable('strategies', {
  id: serial('id').primaryKey(),
  // Stable key matching `src/lib/rules/strategies/*` (e.g. "max_traditional_ira_2025").
  key: varchar('key', { length: 96 }).notNull().unique(),
  name: text('name').notNull(),
  category: varchar('category', { length: 64 }).notNull(), // retirement, hsa, charitable, etc.
  description: text('description').notNull(),
  defaultCitations: jsonb('default_citations').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  taxYear: integer('tax_year').notNull(),
  isActive: boolean('is_active').default(true).notNull(),
  /** Strategies in the same group share an IRS limit (e.g. Trad + Roth IRA). */
  dedupGroup: varchar('dedup_group', { length: 64 }),
});

export const recommendations = pgTable(
  'recommendations',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => taxpayerProfiles.id, { onDelete: 'cascade' }),
    returnId: uuid('return_id').references(() => taxReturns.id, { onDelete: 'set null' }),
    strategyId: integer('strategy_id')
      .notNull()
      .references(() => strategies.id),

    status: strategyStatusEnum('status').notNull(),
    estimatedSavings: numeric('estimated_savings', { precision: 14, scale: 2 }),
    priority: integer('priority').notNull().default(50), // 0–100; sort desc

    // Confidence is computed: w1*rule_certainty + w2*retrieval_score + w3*llm_self_report.
    confidence: numeric('confidence', { precision: 4, scale: 3 }),
    ruleCertainty: numeric('rule_certainty', { precision: 4, scale: 3 }),
    retrievalScore: numeric('retrieval_score', { precision: 4, scale: 3 }),
    llmConfidence: numeric('llm_confidence', { precision: 4, scale: 3 }),

    // LLM narration (kept short; reasoning + action steps).
    rationale: text('rationale'),
    actionSteps: jsonb('action_steps').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
    assumptions: jsonb('assumptions').$type<Record<string, unknown>>(),
    deadlines: jsonb('deadlines').$type<{ label: string; date: string }[]>(),

    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [
    index('reco_profile_priority_idx').on(t.profileId, t.priority),
    index('reco_strategy_idx').on(t.strategyId),
  ],
);

export const recommendationCitations = pgTable(
  'recommendation_citations',
  {
    recommendationId: uuid('recommendation_id')
      .notNull()
      .references(() => recommendations.id, { onDelete: 'cascade' }),
    chunkId: uuid('chunk_id')
      .notNull()
      .references(() => irsChunks.id, { onDelete: 'restrict' }),
    relevance: numeric('relevance', { precision: 4, scale: 3 }),
    excerpt: text('excerpt'),
  },
  (t) => [primaryKey({ columns: [t.recommendationId, t.chunkId] })],
);

/* ---------------------------------------------------------------------- */
/* Notifications + vendors                                                */
/* ---------------------------------------------------------------------- */

export const notifications = pgTable(
  'notifications',
  {
    id: uuid('id').primaryKey().defaultRandom(),
    profileId: uuid('profile_id')
      .notNull()
      .references(() => taxpayerProfiles.id, { onDelete: 'cascade' }),
    kind: notificationKindEnum('kind').notNull(),
    title: text('title').notNull(),
    body: text('body').notNull(),
    payload: jsonb('payload').$type<Record<string, unknown>>(),
    triggerAt: timestamp('trigger_at', { withTimezone: true }).notNull(),
    deliveredAt: timestamp('delivered_at', { withTimezone: true }),
    readAt: timestamp('read_at', { withTimezone: true }),
    createdAt: timestamp('created_at', { withTimezone: true }).defaultNow().notNull(),
  },
  (t) => [index('notifications_profile_trigger_idx').on(t.profileId, t.triggerAt)],
);

export const vendors = pgTable('vendors', {
  id: uuid('id').primaryKey().defaultRandom(),
  name: text('name').notNull(),
  category: varchar('category', { length: 64 }).notNull(), // hsa_provider, robo_advisor, cpa, estate_attorney
  description: text('description').notNull(),
  url: text('url'),
  pricingModel: varchar('pricing_model', { length: 64 }),
  minBalance: numeric('min_balance', { precision: 14, scale: 2 }),
  states: jsonb('states').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  tags: jsonb('tags').$type<string[]>().default(sql`'[]'::jsonb`).notNull(),
  embedding: vector('embedding', { dimensions: 1536 }),
  rating: numeric('rating', { precision: 3, scale: 2 }),
  isActive: boolean('is_active').default(true).notNull(),
});

/* ---------------------------------------------------------------------- */
/* Audit log — append-only                                                */
/* ---------------------------------------------------------------------- */

export const auditLog = pgTable(
  'audit_log',
  {
    id: serial('id').primaryKey(),
    occurredAt: timestamp('occurred_at', { withTimezone: true }).defaultNow().notNull(),
    actorUserId: uuid('actor_user_id').references(() => users.id, { onDelete: 'set null' }),
    profileId: uuid('profile_id').references(() => taxpayerProfiles.id, { onDelete: 'set null' }),
    action: auditActionEnum('action').notNull(),
    targetType: varchar('target_type', { length: 64 }),
    targetId: text('target_id'),
    metadata: jsonb('metadata').$type<Record<string, unknown>>(),
    // For LLM calls: model, prompt hash, token usage, retrieval ids — fully reproducible.
    requestHash: varchar('request_hash', { length: 64 }),
  },
  (t) => [
    index('audit_profile_time_idx').on(t.profileId, t.occurredAt),
    index('audit_action_time_idx').on(t.action, t.occurredAt),
  ],
);

/* ---------------------------------------------------------------------- */
/* Type exports                                                           */
/* ---------------------------------------------------------------------- */

export type User = typeof users.$inferSelect;
export type TaxpayerProfile = typeof taxpayerProfiles.$inferSelect;
export type TaxReturn = typeof taxReturns.$inferSelect;
export type TaxReturnLineItem = typeof taxReturnLineItems.$inferSelect;
export type IrsDocument = typeof irsDocuments.$inferSelect;
export type IrsChunk = typeof irsChunks.$inferSelect;
export type Strategy = typeof strategies.$inferSelect;
export type Recommendation = typeof recommendations.$inferSelect;
export type Notification = typeof notifications.$inferSelect;
export type Vendor = typeof vendors.$inferSelect;
export type AuditEntry = typeof auditLog.$inferSelect;

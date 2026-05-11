/**
 * Zod schemas used to constrain LLM output.
 * Every LLM call in the system goes through `generateObject` with one of these.
 */
import { z } from 'zod';

/* 1040 line-item extraction --------------------------------------------- */

export const lineItemSchema = z.object({
  code: z.string().regex(/^1040\.(line_)?[a-z0-9_]+$/),
  label: z.string().min(1),
  value: z.number().nullable(),
  rawValue: z.string().nullable(),
  confidence: z.number().min(0).max(1),
});
export type LineItem = z.infer<typeof lineItemSchema>;

export const form1040ExtractionSchema = z.object({
  taxYear: z.number().int().min(1990).max(2100),
  filingStatus: z
    .enum([
      'single',
      'married_filing_jointly',
      'married_filing_separately',
      'head_of_household',
      'qualifying_surviving_spouse',
    ])
    .nullable(),
  lineItems: z.array(lineItemSchema),
  needsMoreInfo: z.boolean(),
  missingFields: z.array(z.string()),
  overallConfidence: z.number().min(0).max(1),
});
export type Form1040Extraction = z.infer<typeof form1040ExtractionSchema>;

/* Recommendation narration --------------------------------------------- */

// All fields are required in the OpenAI strict-mode JSON schema. Where a value
// might naturally be empty (e.g. no deadlines), we still require the array —
// the model is expected to return [] explicitly.
export const narrationSchema = z.object({
  summary: z.string().min(20).max(800),
  actionSteps: z.array(z.string().min(3).max(160)).min(1).max(7),
  deadlines: z.array(
    z.object({
      label: z.string(),
      date: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
    }),
  ),
  citationIds: z.array(z.string()).min(1),
  llmConfidence: z.number().min(0).max(1),
  needsMoreInfo: z.boolean(),
  missingFields: z.array(z.string()),
});
export type Narration = z.infer<typeof narrationSchema>;

/* Roadmap composition --------------------------------------------------- */

export const roadmapSchema = z.object({
  headline: z.string().min(10).max(160),
  quarters: z
    .array(
      z.object({
        label: z.string(), // e.g. "Q1 2026"
        focus: z.string(),
        items: z.array(
          z.object({
            recommendation: z.string(),
            why: z.string(),
            dueBy: z
              .string()
              .regex(/^\d{4}-\d{2}-\d{2}$/)
              .nullable(),
          }),
        ),
      }),
    )
    .min(1),
  longTerm: z.array(z.string()).min(1).max(8),
});
export type Roadmap = z.infer<typeof roadmapSchema>;

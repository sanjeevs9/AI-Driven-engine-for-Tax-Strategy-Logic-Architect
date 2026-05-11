/**
 * AI client.
 *
 * Auto-routes:
 *   - If `AI_GATEWAY_API_KEY` is set → Vercel AI Gateway (provider/model strings).
 *   - Otherwise → direct OpenAI provider via `@ai-sdk/openai` + `OPENAI_API_KEY`.
 *
 * Same callsite in either mode: `model('reasoning')` returns a usable model.
 */
import { embed, generateObject, generateText, streamText } from 'ai';
import type { LanguageModel } from 'ai';
import { openai } from '@ai-sdk/openai';
import type { ZodSchema } from 'zod';
import { getLogger } from '@/lib/utils/logger';

const log = getLogger('ai');
const useGateway = !!process.env.AI_GATEWAY_API_KEY;

/** Strip an optional `openai/` prefix when going direct. */
const stripPrefix = (m: string) => m.replace(/^openai\//, '');

export const MODELS = {
  reasoning: process.env.MODEL_REASONING ?? 'openai/gpt-4o',
  fast: process.env.MODEL_PARSING ?? 'openai/gpt-4o-mini',
  embedding: process.env.MODEL_EMBEDDING ?? 'openai/text-embedding-3-small',
} as const;

export type ModelKey = keyof typeof MODELS;

export function model(key: ModelKey): LanguageModel {
  const raw = MODELS[key];
  return (useGateway ? (raw as unknown as LanguageModel) : openai(stripPrefix(raw))) as LanguageModel;
}

export function embeddingModel(): ReturnType<typeof openai.textEmbeddingModel> {
  const raw = MODELS.embedding;
  return (useGateway
    ? (raw as unknown as ReturnType<typeof openai.textEmbeddingModel>)
    : openai.textEmbeddingModel(stripPrefix(raw))) as ReturnType<typeof openai.textEmbeddingModel>;
}

export interface LlmCallOptions {
  system: string;
  prompt: string;
  modelKey?: ModelKey;
  temperature?: number;
  maxTokens?: number;
}

export async function llmText(opts: LlmCallOptions) {
  return generateText({
    model: model(opts.modelKey ?? 'reasoning'),
    system: opts.system,
    prompt: opts.prompt,
    temperature: opts.temperature ?? 0.2,
    maxOutputTokens: opts.maxTokens ?? 2048,
  });
}

export function llmStream(opts: LlmCallOptions) {
  return streamText({
    model: model(opts.modelKey ?? 'reasoning'),
    system: opts.system,
    prompt: opts.prompt,
    temperature: opts.temperature ?? 0.2,
  });
}

export async function llmObject<T>(opts: LlmCallOptions & { schema: ZodSchema<T> }) {
  const k = opts.modelKey ?? 'reasoning';
  const t = log.timer('llm_object_done', { model: MODELS[k], promptLen: opts.prompt.length });
  try {
    const res = await generateObject({
      model: model(k),
      system: opts.system,
      prompt: opts.prompt,
      schema: opts.schema,
      temperature: opts.temperature ?? 0,
      maxOutputTokens: opts.maxTokens ?? 2048,
    });
    t({ tokensIn: res.usage?.inputTokens ?? null, tokensOut: res.usage?.outputTokens ?? null });
    return res;
  } catch (e) {
    log.error('llm_object_failed', { model: MODELS[k], message: (e as Error).message });
    throw e;
  }
}

export async function embedText(value: string): Promise<number[]> {
  const t = log.timer('embed_done', { model: MODELS.embedding, chars: value.length });
  try {
    const res = await embed({ model: embeddingModel(), value });
    t({ dims: res.embedding.length });
    return res.embedding;
  } catch (e) {
    log.error('embed_failed', { message: (e as Error).message });
    throw e;
  }
}

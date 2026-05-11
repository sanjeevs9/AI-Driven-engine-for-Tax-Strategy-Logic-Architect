/**
 * Final confidence score for a recommendation.
 *
 * confidence = w_rule * ruleCertainty
 *            + w_retrieval * retrievalScore
 *            + w_llm * llmSelfReport
 *
 * Weights are calibrated empirically. Anything below 0.5 should be surfaced
 * to the user as low-confidence and not auto-promoted in the roadmap.
 */
export interface ConfidenceInputs {
  ruleCertainty: number; // 0..1, from the deterministic rule
  retrievalScore: number; // 0..1, from retriever.retrievalConfidence
  llmConfidence: number; // 0..1, self-reported by the model
}

export const DEFAULT_WEIGHTS = { rule: 0.55, retrieval: 0.25, llm: 0.2 } as const;

export function compositeConfidence(
  inputs: ConfidenceInputs,
  weights = DEFAULT_WEIGHTS,
): number {
  const c =
    weights.rule * clamp(inputs.ruleCertainty) +
    weights.retrieval * clamp(inputs.retrievalScore) +
    weights.llm * clamp(inputs.llmConfidence);
  return +c.toFixed(3);
}

const clamp = (n: number) => Math.max(0, Math.min(1, Number.isFinite(n) ? n : 0));

export function confidenceLabel(score: number): 'high' | 'medium' | 'low' {
  if (score >= 0.8) return 'high';
  if (score >= 0.5) return 'medium';
  return 'low';
}

import type { ContextLayer, LayerBudgets } from "./types.js";

export const DEFAULT_CONTEXT_MAX_TOKENS = 32_000;

export const DEFAULT_LAYER_BUDGETS: LayerBudgets = {
  L0: 0.10,
  L1: 0.15,
  L2: 0.15,
  L3: 0.30,
  L4: 0.20,
  L5: 0.10
};

export const TRUNCATION_MARKER = "...[truncated]";

/** Token estimate: chars/4 fallback (no tokenizer dependency). */
export function estimateTokens(text: string): number {
  if (!text) return 0;
  return Math.ceil(text.length / 4);
}

export interface TruncateResult {
  text: string;
  truncated: boolean;
}

export function truncateToTokens(text: string, maxTokens: number): TruncateResult {
  if (estimateTokens(text) <= maxTokens) return { text, truncated: false };
  const maxChars = Math.max(0, Math.floor(maxTokens * 4));
  if (maxChars === 0) return { text: "", truncated: true };
  if (maxChars <= TRUNCATION_MARKER.length) {
    // Not enough room for content plus marker; keep the marker when it fits.
    return { text: TRUNCATION_MARKER.slice(0, maxChars), truncated: true };
  }
  const available = maxChars - TRUNCATION_MARKER.length - 1;
  const head = text.slice(0, available).replace(/\s+$/, "");
  return { text: `${head}\n${TRUNCATION_MARKER}`, truncated: true };
}

export interface AppliedBudget {
  layers: Record<ContextLayer, string>;
  totalEstimatedTokens: number;
  dropped: string[];
  warnings: string[];
}

export interface BudgetOptions {
  maxTokens?: number;
  layerBudgets?: Partial<LayerBudgets>;
  /** Optional sink for L0/L1 overflow warnings. */
  warnings?: string[];
}

const PRIORITY_ORDER: ContextLayer[] = ["L0", "L1", "L3", "L2", "L4", "L5"];

/**
 * Applies per-layer token budgets. L0/L1 are never truncated; remaining layers
 * are truncated inside their layer in priority order L3 > L2 > L4 > L5.
 */
export function applyLayerBudgets(
  raw: Record<ContextLayer, string>,
  options: BudgetOptions = {}
): AppliedBudget {
  const maxTokens = options.maxTokens ?? DEFAULT_CONTEXT_MAX_TOKENS;
  const budgets: LayerBudgets = { ...DEFAULT_LAYER_BUDGETS, ...options.layerBudgets };
  const warnings: string[] = [];
  const dropped: string[] = [];
  const layers = { ...raw };
  const l0Tokens = estimateTokens(layers.L0);
  const l1Tokens = estimateTokens(layers.L1);

  const l0Budget = maxTokens * budgets.L0;
  const l1Budget = maxTokens * budgets.L1;
  if (l0Tokens > l0Budget) warnings.push(`L0_goal exceeds its budget (${l0Tokens} > ${Math.floor(l0Budget)} tokens); kept untrimmed`);
  if (l1Tokens > l1Budget) warnings.push(`L1_plan exceeds its budget (${l1Tokens} > ${Math.floor(l1Budget)} tokens); kept untrimmed`);
  if (l0Tokens + l1Tokens > l0Budget + l1Budget) {
    warnings.push(`L0+L1 exceed their combined budget (${l0Tokens + l1Tokens} > ${Math.floor(l0Budget + l1Budget)} tokens); kept untrimmed`);
  }
  if (l0Tokens + l1Tokens > maxTokens) {
    warnings.push(`L0+L1 exceed the total context budget (${l0Tokens + l1Tokens} > ${maxTokens} tokens); kept untrimmed`);
  }

  let remainingTokens = maxTokens - l0Tokens - l1Tokens;
  const fixed = new Set<ContextLayer>(["L0", "L1"]);

  for (const layer of PRIORITY_ORDER) {
    if (fixed.has(layer)) continue;
    const text = layers[layer];
    if (!text) {
      layers[layer] = "";
      continue;
    }
    const cap = Math.max(0, Math.min(maxTokens * budgets[layer], remainingTokens));
    const allowed = Math.floor(cap);
    const result = truncateToTokens(text, allowed);
    layers[layer] = result.text;
    if (result.truncated) {
      if (!result.text) dropped.push(`${layer}: dropped (budget exceeded)`);
      else dropped.push(`${layer}: truncated (${estimateTokens(text)} -> ${estimateTokens(result.text)} tokens)`);
    }
    remainingTokens -= estimateTokens(result.text);
  }

  const totalEstimatedTokens = PRIORITY_ORDER.reduce(
    (sum, layer) => sum + estimateTokens(layers[layer]),
    0
  );
  options.warnings?.push(...warnings);
  return { layers, totalEstimatedTokens, dropped, warnings };
}

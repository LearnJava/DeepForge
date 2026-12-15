import type { Usage } from "../types.js";

export interface PriceSchedule {
  id: string;
  currency: "USD";
  inputPerMillion: number;
  cachedInputPerMillion: number;
  outputPerMillion: number;
}

export interface UsageEntry {
  model: string;
  usage: Usage;
  estimatedCostUsd?: number;
  priceScheduleId?: string;
  costConfidence: "estimated" | "unavailable";
}

export function estimateCost(usage: Usage, price?: PriceSchedule): number | undefined {
  if (!price || usage.promptTokens === undefined || usage.completionTokens === undefined) return undefined;
  const cached = Math.min(usage.cachedPromptTokens ?? 0, usage.promptTokens);
  const uncached = Math.max(0, usage.promptTokens - cached);
  return (
    uncached * price.inputPerMillion +
    cached * price.cachedInputPerMillion +
    usage.completionTokens * price.outputPerMillion
  ) / 1_000_000;
}

export function formatUsd(value: number | undefined): string {
  return value === undefined ? "cost unavailable" : `$${value.toFixed(6)}`;
}

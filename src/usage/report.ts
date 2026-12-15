import type { Usage } from "../types.js";
import { estimateCost, formatUsd, type PriceSchedule, type UsageEntry } from "./cost-ledger.js";
import { findSchedule } from "./pricing.js";
import type { PriceFile } from "./pricing.js";

export interface UsageRecord {
  at: string;
  model: string;
  latencyMs: number;
  usage: Usage;
}

export interface SessionUsageSummary {
  sessionId: string;
  requests: number;
  promptTokens: number;
  completionTokens: number;
  cachedPromptTokens: number;
  reasoningTokens: number;
  cacheHitRate?: number;
  totalLatencyMs: number;
  estimatedCostUsd?: number;
  costConfidence: "estimated" | "unavailable" | "partial";
  byModel: Record<string, { requests: number; promptTokens: number; completionTokens: number }>;
}

type Schedule = PriceFile["schedules"][number];

export function summarizeUsage(sessionId: string, records: UsageRecord[], schedules: Schedule[]): SessionUsageSummary {
  const summary: SessionUsageSummary = {
    sessionId,
    requests: records.length,
    promptTokens: 0,
    completionTokens: 0,
    cachedPromptTokens: 0,
    reasoningTokens: 0,
    totalLatencyMs: 0,
    costConfidence: "unavailable",
    byModel: {}
  };
  let costSum = 0;
  let costCount = 0;

  for (const r of records) {
    const u = r.usage;
    summary.promptTokens += u.promptTokens ?? 0;
    summary.completionTokens += u.completionTokens ?? 0;
    summary.cachedPromptTokens += u.cachedPromptTokens ?? 0;
    summary.reasoningTokens += u.reasoningTokens ?? 0;
    summary.totalLatencyMs += r.latencyMs;
    const bm = (summary.byModel[r.model] ??= { requests: 0, promptTokens: 0, completionTokens: 0 });
    bm.requests++;
    bm.promptTokens += u.promptTokens ?? 0;
    bm.completionTokens += u.completionTokens ?? 0;

    const schedule = findSchedule(schedules, r.model);
    const cost = estimateCost(u, schedule ? {
      id: schedule.id, currency: schedule.currency,
      inputPerMillion: schedule.inputPerMillion,
      cachedInputPerMillion: schedule.cachedInputPerMillion,
      outputPerMillion: schedule.outputPerMillion
    } : undefined);
    if (cost !== undefined) {
      costSum += cost;
      costCount++;
    }
  }

  if (summary.promptTokens > 0) {
    summary.cacheHitRate = summary.cachedPromptTokens / summary.promptTokens;
  }
  if (records.length > 0) {
    if (costCount === records.length) {
      summary.estimatedCostUsd = costSum;
      summary.costConfidence = "estimated";
    } else if (costCount > 0) {
      summary.estimatedCostUsd = costSum;
      summary.costConfidence = "partial";
    }
  }
  return summary;
}

export function formatSummary(s: SessionUsageSummary): string {
  const lines = [
    `Session: ${s.sessionId}`,
    `Requests: ${s.requests} | latency: ${(s.totalLatencyMs / 1000).toFixed(1)}s`,
    `Tokens: prompt=${s.promptTokens} completion=${s.completionTokens} cached=${s.cachedPromptTokens} reasoning=${s.reasoningTokens}`,
    s.cacheHitRate !== undefined ? `Cache hit rate (provider-reported): ${(s.cacheHitRate * 100).toFixed(1)}%` : "",
    `Estimated cost: ${formatUsd(s.estimatedCostUsd)} (${s.costConfidence})`
  ];
  for (const [model, bm] of Object.entries(s.byModel)) {
    lines.push(`  ${model}: ${bm.requests} req, ${bm.promptTokens}+${bm.completionTokens} tok`);
  }
  return lines.filter(Boolean).join("\n");
}

export type { UsageEntry };

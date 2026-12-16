import { createHash } from "node:crypto";
import type { ContextPack } from "../context/types.js";
import type { Usage } from "../types.js";

export type PrefixLayer = "L0" | "L1" | "L2";

export const PREFIX_LAYERS: readonly PrefixLayer[] = ["L0", "L1", "L2"];

export interface PromptPrefix {
  /** Stable text in canonical L0 -> L1 -> L2 order. */
  text: string;
  /** Layers with non-empty content, in prefix order. */
  layers: PrefixLayer[];
  /** Diagnostic local hash; never evidence of a provider cache hit (ADR-004). */
  hash: string;
}

export type PrefixSource = Pick<ContextPack, "L0_goal" | "L1_plan" | "L2_repoMap">;

/**
 * Builds the stable provider-cache prefix: L0 + L1, plus L2 when present.
 * Rendering is deterministic and adds no timestamps or random IDs.
 */
export function buildPromptPrefix(pack: PrefixSource): PromptPrefix {
  const entries: Array<[PrefixLayer, string]> = [
    ["L0", pack.L0_goal],
    ["L1", pack.L1_plan],
    ["L2", pack.L2_repoMap]
  ];
  const included = entries.filter(([, body]) => body.trim().length > 0);
  const text = included
    .map(([layer, body]) => `## ${layer}\n${body.trim()}`)
    .join("\n\n");
  const hash = createHash("sha256").update(text).digest("hex");
  return { text, layers: included.map(([layer]) => layer), hash };
}

export interface ProviderCacheStats {
  /** Requests observed by the agent, with or without provider usage. */
  requests: number;
  requestsWithUsage: number;
  requestsWithCachedUsage: number;
  promptTokens: number;
  cachedPromptTokens: number;
  /** cachedPromptTokens / promptTokens from provider-reported fields; null when unknown. */
  cacheHitRate: number | null;
}

/**
 * Provider cache analytics. Only provider-reported usage counts (ADR-004):
 * a matching local prefix hash never increments cached tokens or hits.
 */
export class ProviderCacheAnalytics {
  private requests = 0;
  private requestsWithUsage = 0;
  private requestsWithCachedUsage = 0;
  private promptTokens = 0;
  private cachedPromptTokens = 0;

  record(usage: Usage | undefined): void {
    this.requests++;
    if (!usage) return;
    this.requestsWithUsage++;
    if (usage.promptTokens !== undefined) this.promptTokens += usage.promptTokens;
    if (usage.cachedPromptTokens !== undefined) {
      this.cachedPromptTokens += usage.cachedPromptTokens;
      this.requestsWithCachedUsage++;
    }
  }

  snapshot(): ProviderCacheStats {
    const knownHitRate =
      this.requestsWithCachedUsage > 0 && this.promptTokens > 0
        ? this.cachedPromptTokens / this.promptTokens
        : null;
    return {
      requests: this.requests,
      requestsWithUsage: this.requestsWithUsage,
      requestsWithCachedUsage: this.requestsWithCachedUsage,
      promptTokens: this.promptTokens,
      cachedPromptTokens: this.cachedPromptTokens,
      cacheHitRate: knownHitRate
    };
  }
}

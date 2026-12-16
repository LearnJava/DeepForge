import { contextPackLayerSizes } from "../context/builder.js";
import type { ContextLayer, ContextPack } from "../context/types.js";
import type { TraceEvent } from "../observability/events.js";

export type CostLayer = ContextLayer;

export interface LayerUsage {
  layer: CostLayer;
  presentTokens: number;
  used: boolean;
  /** Number of trace events that show this layer being consumed. */
  evidence: number;
}

export interface RedundantCall {
  callKey: string;
  name: string;
  count: number;
  redundantCount: number;
  resultChars: number;
}

export interface CostAnalysis {
  /** True when the trace contains a context.built/context.compacted observation. */
  observed: boolean;
  layers: Record<CostLayer, LayerUsage>;
  unusedLayers: CostLayer[];
  redundantCalls: RedundantCall[];
  cachedHits: number;
}

export interface OptimizedContext {
  pack: ContextPack;
  removedLayers: CostLayer[];
  savedTokens: number;
  analysis: CostAnalysis;
}

const LAYERS: CostLayer[] = ["L0", "L1", "L2", "L3", "L4", "L5"];

// L0/L1 are never cut; L3/L5 carry TaskState recall anchors (files, decisions,
// tests, lessons) validated by compaction, so only L2/L4 are trace-removable.
const RECALL_CRITICAL_LAYERS = new Set<CostLayer>(["L0", "L1", "L3", "L5"]);
const REMOVABLE_LAYERS: CostLayer[] = ["L2", "L4"];

const READ_ONLY_TOOLS = new Set([
  "read_file",
  "list_files",
  "search_text",
  "git_status",
  "git_diff"
]);

const REPO_TOOLS = new Set(["list_files", "search_text", "git_status", "git_diff"]);
const FILE_TOOLS = new Set(["read_file", "write_file", "apply_patch"]);

function emptyLayers(): Record<CostLayer, LayerUsage> {
  return {
    L0: { layer: "L0", presentTokens: 0, used: false, evidence: 0 },
    L1: { layer: "L1", presentTokens: 0, used: false, evidence: 0 },
    L2: { layer: "L2", presentTokens: 0, used: false, evidence: 0 },
    L3: { layer: "L3", presentTokens: 0, used: false, evidence: 0 },
    L4: { layer: "L4", presentTokens: 0, used: false, evidence: 0 },
    L5: { layer: "L5", presentTokens: 0, used: false, evidence: 0 }
  };
}

function isLayer(value: string): value is CostLayer {
  return (LAYERS as string[]).includes(value);
}

function positiveTokenMap(value: unknown): Partial<Record<CostLayer, number>> {
  if (!value || typeof value !== "object" || Array.isArray(value)) return {};
  const out: Partial<Record<CostLayer, number>> = {};
  for (const [key, raw] of Object.entries(value as Record<string, unknown>)) {
    if (!isLayer(key) || typeof raw !== "number" || !Number.isFinite(raw) || raw <= 0) continue;
    out[key] = Math.max(out[key] ?? 0, raw);
  }
  return out;
}

interface CallRecord {
  name: string;
  count: number;
  resultChars: number;
}

/** Finds repeated identical read-only tool calls in a trace. */
export function findRedundantCalls(events: TraceEvent[]): RedundantCall[] {
  const calls = new Map<string, CallRecord>();
  for (const event of events) {
    if (event.type !== "tool.called") continue;
    const payload = event.payload;
    const name = typeof payload.name === "string" ? payload.name : "";
    if (!READ_ONLY_TOOLS.has(name)) continue;
    const callKey = typeof payload.callKey === "string" && payload.callKey
      ? payload.callKey
      : `${name}:${JSON.stringify(payload)}`;
    const resultChars = typeof payload.resultChars === "number" && Number.isFinite(payload.resultChars)
      ? Math.max(0, payload.resultChars)
      : 0;
    const existing = calls.get(callKey);
    if (existing) {
      existing.count++;
      existing.resultChars += resultChars;
    } else {
      calls.set(callKey, { name, count: 1, resultChars });
    }
  }
  const redundant: RedundantCall[] = [];
  for (const [callKey, record] of calls) {
    if (record.count <= 1) continue;
    const redundantCount = record.count - 1;
    redundant.push({
      callKey,
      name: record.name,
      count: record.count,
      redundantCount,
      resultChars: Math.round(record.resultChars * (redundantCount / record.count))
    });
  }
  return redundant.sort((a, b) => b.redundantCount - a.redundantCount || a.callKey.localeCompare(b.callKey));
}

/**
 * Derives which context layers were actually consumed from Stage 3-6 trace
 * events, and which read-only calls were repeated. Layer presence comes from
 * context.built/context.compacted sizes; usage comes from later actions.
 */
export function analyzeTrace(events: TraceEvent[]): CostAnalysis {
  const layers = emptyLayers();
  let observed = false;
  let cachedHits = 0;

  const mark = (layer: CostLayer) => {
    layers[layer].used = true;
    layers[layer].evidence++;
  };

  for (const event of events) {
    const payload = event.payload;
    switch (event.type) {
      case "context.built":
      case "context.compacted": {
        const present = positiveTokenMap(payload.layers ?? payload.sizes);
        if (Object.keys(present).length > 0) observed = true;
        for (const [layer, tokens] of Object.entries(present) as Array<[CostLayer, number]>) {
          layers[layer].presentTokens = Math.max(layers[layer].presentTokens, tokens);
        }
        if (event.type === "context.compacted") mark("L5");
        // Goal/safety instructions are always consumed by every subsequent turn.
        if (layers.L0.presentTokens > 0) mark("L0");
        if (layers.L1.presentTokens > 0) mark("L1");
        break;
      }
      case "taskstate.updated":
      case "plan.updated":
      case "evidence.added":
      case "test.run":
        mark("L1");
        if (event.type === "taskstate.updated" && typeof payload.path === "string") mark("L3");
        break;
      case "tool.called": {
        const name = typeof payload.name === "string" ? payload.name : "";
        mark("L4");
        if (REPO_TOOLS.has(name) || name === "read_file") mark("L2");
        if (FILE_TOOLS.has(name) || name === "run_command") mark("L3");
        break;
      }
      case "symbolQuery":
        mark("L2");
        mark("L3");
        break;
      case "file.cache_hit":
        mark("L3");
        break;
      case "cache.hit": {
        cachedHits++;
        if (payload.level === "file") mark("L3");
        else if (payload.level === "tool") mark("L4");
        break;
      }
      default:
        break;
    }
  }

  const unusedLayers = LAYERS.filter(layer => layers[layer].presentTokens > 0 && !layers[layer].used);
  return {
    observed,
    layers,
    unusedLayers,
    redundantCalls: findRedundantCalls(events),
    cachedHits
  };
}

/**
 * Removes trace-unused context layers without breaking recall: L0/L1 and the
 * anchor-bearing L3/L5 are never removed, so replay/compaction anchors stay.
 * With no observed context in the trace the pack is returned unchanged.
 */
export function optimizeContextPack(pack: ContextPack, events: TraceEvent[]): OptimizedContext {
  const analysis = analyzeTrace(events);
  if (!analysis.observed) {
    return { pack: { ...pack, dropped: [...pack.dropped] }, removedLayers: [], savedTokens: 0, analysis };
  }
  const next: ContextPack = {
    ...pack,
    dropped: [...pack.dropped]
  };
  const removedLayers: CostLayer[] = [];
  let savedTokens = 0;
  for (const layer of REMOVABLE_LAYERS) {
    if (RECALL_CRITICAL_LAYERS.has(layer)) continue;
    if (!analysis.unusedLayers.includes(layer)) continue;
    const before = contextPackLayerSizes(next)[layer];
    if (before <= 0) continue;
    if (layer === "L2" && next.L2_repoMap) next.L2_repoMap = "";
    else if (layer === "L4" && next.L4_recent) next.L4_recent = "";
    else continue;
    removedLayers.push(layer);
    savedTokens += before;
    next.dropped.push(`${layer}: dropped (unused in trace)`);
  }
  if (removedLayers.length) {
    const sizes = contextPackLayerSizes(next);
    next.totalEstimatedTokens = LAYERS.reduce((sum, layer) => sum + sizes[layer], 0);
  }
  return { pack: next, removedLayers, savedTokens, analysis };
}

export class CostOptimizer {
  analyze(events: TraceEvent[]): CostAnalysis {
    return analyzeTrace(events);
  }

  optimizePack(pack: ContextPack, events: TraceEvent[]): OptimizedContext {
    return optimizeContextPack(pack, events);
  }
}

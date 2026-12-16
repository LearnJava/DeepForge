import type { LoopDetectionResult } from "./loop-detection.js";
import type { ProgressUpdate } from "./tracker.js";

export type ControllerStrategy = "switch_tool" | "narrow_scope" | "record_lesson" | "block_and_compact";

export const CONTROLLER_STRATEGIES: ControllerStrategy[] = [
  "switch_tool",
  "narrow_scope",
  "record_lesson",
  "block_and_compact"
];

export interface ControllerConfig {
  maxStepsWithoutProgress: number;
  maxCriticalWindows: number;
}

export const DEFAULT_CONTROLLER_CONFIG: ControllerConfig = {
  maxStepsWithoutProgress: 6,
  maxCriticalWindows: 2
};

export interface FailedAttemptDraft {
  action: string;
  approach: string;
  reason: string;
  lesson: string;
}

export interface ControllerDecision {
  outcome: "none" | "intervene" | "stop_stalled";
  strategy?: ControllerStrategy;
  nextAction?: string;
  failedAttempt?: FailedAttemptDraft;
  openQuestion?: string;
  forceCompaction?: boolean;
  message?: string;
}

export interface ControllerCall {
  name: string;
  args: string;
}

const RANGE_KEYS = new Set(["offset", "limit", "start", "end"]);
const PATH_KEYS = new Set(["path", "file", "filePath", "directory", "dir"]);
const QUERY_KEYS = new Set(["query", "pattern", "text", "keywords"]);

function normalizePath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .toLowerCase();
}

function tokenize(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === "string")return value.trim().toLowerCase().replace(/\s+/g, " ");
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(value as Record<string, unknown>).sort()) {
      if (RANGE_KEYS.has(key)) continue;
      const nested = (value as Record<string, unknown>)[key];
      if (PATH_KEYS.has(key) && typeof nested === "string") out[key] = normalizePath(nested);
      else if (QUERY_KEYS.has(key) && typeof nested === "string") out[key] = tokenize(nested).sort().join(" ");
      else out[key] = normalizeValue(nested);
    }
    return out;
  }
  return value;
}

/** Normalized call key: cosmetic drift (case, spacing, key order, range drift) maps to the same key. */
export function callKey(name: string, args: string): string {
  let normalized: unknown;
  try {
    normalized = normalizeValue(JSON.parse(args));
  } catch {
    normalized = args.trim().toLowerCase().replace(/\s+/g, " ");
  }
  return `${name}:${JSON.stringify(normalized)}`;
}

/**
 * Escalates strategies on stagnation/loops, blocks cosmetic repeats of a
 * loop-detected call and stops the run after critical no-progress windows.
 */
export class NextActionController {
  private readonly config: ControllerConfig;
  private strategyIndex = 0;
  private blockedCall: { key: string; name: string; args: string } | undefined;

  constructor(config: Partial<ControllerConfig> = {}) {
    this.config = { ...DEFAULT_CONTROLLER_CONFIG, ...config };
  }

  observeProgress(update: ProgressUpdate): ControllerDecision {
    if (update.progressed) {
      this.blockedCall = undefined;
      return { outcome: "none" };
    }
    if (!update.stalled) return { outcome: "none" };

    const windowSize = Math.max(1, this.config.maxStepsWithoutProgress);
    const windows = Math.floor(update.stepsWithoutProgress / windowSize);
    if (windows >= this.config.maxCriticalWindows) {
      return {
        outcome: "stop_stalled",
        message:
          `Stopped (stalled): no progress for ${update.stepsWithoutProgress} steps ` +
          `(${windows} critical windows of ${windowSize} steps).`
      };
    }
    return this.intervene(
      `no progress for ${update.stepsWithoutProgress} step(s) without a new fact, file, plan step, test or diff`
    );
  }

  observeLoop(loop: LoopDetectionResult, call?: ControllerCall): ControllerDecision {
    if (call) this.blockedCall = { key: callKey(call.name, call.args), name: call.name, args: call.args };
    return this.intervene(`${loop.type} loop: ${loop.evidence.join("; ")}`, call?.name);
  }

  /** Returns a reason when the call repeats a loop-detected call with cosmetic drift only. */
  checkToolCall(name: string, args: string): string | undefined {
    if (!this.blockedCall) return undefined;
    if (callKey(name, args) !== this.blockedCall.key) {
      this.blockedCall = undefined;
      return undefined;
    }
    // Exact repeats stay with the persisted loop guard, which stops the run as failed.
    if (name === this.blockedCall.name && args === this.blockedCall.args) return undefined;
    return (
      `Blocked: tool "${name}" repeats a detected loop with only cosmetic parameter changes. ` +
      "Choose a different tool or a genuinely different target."
    );
  }

  private nextStrategy(): ControllerStrategy {
    const strategy = CONTROLLER_STRATEGIES[Math.min(this.strategyIndex, CONTROLLER_STRATEGIES.length - 1)]!;
    this.strategyIndex++;
    return strategy;
  }

  private intervene(reason: string, toolName?: string): ControllerDecision {
    const strategy = this.nextStrategy();
    const tool = toolName ?? "the current tool";
    switch (strategy) {
      case "switch_tool":
        return {
          outcome: "intervene",
          strategy,
          nextAction: `Change strategy: use a different tool than ${tool}. Do not retry the same call with altered parameters.`,
          message: `Strategy change (${reason}): switch to a different tool than ${tool}.`
        };
      case "narrow_scope":
        return {
          outcome: "intervene",
          strategy,
          nextAction: `Narrow the scope: focus on a smaller file/range or a more specific query than ${tool}.`,
          message: `Strategy change (${reason}): narrow the scope instead of repeating ${tool}.`
        };
      case "record_lesson":
        return {
          outcome: "intervene",
          strategy,
          failedAttempt: {
            action: tool,
            approach: "repeat the same call/strategy",
            reason,
            lesson: `Repeating ${tool} without new information makes no progress; switch tool or narrow the scope.`
          },
          nextAction: `Record the failed attempt lesson and choose a different approach than ${tool}.`,
          message: `Strategy change (${reason}): the failed attempt and lesson were recorded.`
        };
      case "block_and_compact":
        return {
          outcome: "intervene",
          strategy,
          openQuestion: `Stuck without progress (${reason}): which different approach should be taken?`,
          forceCompaction: true,
          nextAction: `Marked blocked (${reason}); re-plan from the compacted state with a different approach.`,
          message: `Strategy change (${reason}): the step is marked blocked, an open question is recorded and context will be compacted.`
        };
    }
  }
}

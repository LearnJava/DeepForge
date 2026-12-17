import type { LoopDetectionResult } from "./loop-detection.js";
import type { ProgressSignals, ProgressUpdate } from "./tracker.js";
import type { PlanStep } from "../task/types.js";

export type ControllerStrategy = "switch_tool" | "narrow_scope" | "record_lesson" | "block_and_compact";
export type TaskDifficulty = "small" | "medium" | "hard";

export const CONTROLLER_STRATEGIES: ControllerStrategy[] = [
  "switch_tool",
  "narrow_scope",
  "record_lesson",
  "block_and_compact"
];

export interface ControllerConfig {
  maxStepsWithoutProgress: number;
  maxCriticalWindows: number;
  /** Difficulty widens the no-progress window for hard tasks (12 instead of 6). */
  difficulty?: TaskDifficulty;
  /** Hard cap of interventions per run. */
  maxInterventions?: number;
  /** Minimum turns between two interventions. */
  cooldownTurns?: number;
  /** Intervention only when the window progress score is below this threshold. */
  progressScoreThreshold?: number;
}

export const DEFAULT_CONTROLLER_CONFIG: ControllerConfig = {
  maxStepsWithoutProgress: 6,
  maxCriticalWindows: 2,
  difficulty: "medium",
  maxInterventions: 3,
  cooldownTurns: 5,
  progressScoreThreshold: 0.1
};

export interface ControllerProgressContext {
  turn?: number;
  plan?: PlanStep[];
  openQuestions?: string[];
  failedAttempts?: unknown[];
  hasBudgetLeft?: boolean;
  /** TaskState delta accumulated so far in the current turn (loop gate). */
  currentSignals?: ProgressSignals;
}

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

interface CallRange {
  offset?: number;
  limit?: number;
}

interface BlockedCall {
  key: string;
  name: string;
  args: string;
  path?: string;
  range?: CallRange;
}

interface ProgressRecord {
  turn: number;
  progressScore: number;
  progressed: boolean;
  signals: ProgressSignals;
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

function parseCallTarget(name: string, rawArgs: string): { path?: string; range?: CallRange } {
  if (name !== "read_file") return {};
  try {
    const parsed = JSON.parse(rawArgs) as Record<string, unknown>;
    if (!parsed || typeof parsed !== "object") return {};
    const path = typeof parsed.path === "string" ? normalizePath(parsed.path) : undefined;
    const range: CallRange = {
      ...(typeof parsed.offset === "number" ? { offset: parsed.offset } : {}),
      ...(typeof parsed.limit === "number" ? { limit: parsed.limit } : {})
    };
    return {
      ...(path ? { path } : {}),
      ...(range.offset !== undefined || range.limit !== undefined ? { range } : {})
    };
  } catch {
    return {};
  }
}

function rangesOverlap(a: CallRange | undefined, b: CallRange | undefined): boolean {
  if (!a || !b) return true; // full-file read covers any range
  const startA = a.offset ?? 1;
  const endA = a.limit === undefined ? Number.POSITIVE_INFINITY : startA + a.limit - 1;
  const startB = b.offset ?? 1;
  const endB = b.limit === undefined ? Number.POSITIVE_INFINITY : startB + b.limit - 1;
  return startA <= endB && startB <= endA;
}

function hasAnySignal(signals: ProgressSignals | undefined): boolean {
  if (!signals) return false;
  return (
    signals.newFacts > 0 ||
    signals.newFiles > 0 ||
    signals.resolvedHypotheses > 0 ||
    signals.planCompleted > 0 ||
    signals.testResultChanges > 0 ||
    signals.diffChanges > 0
  );
}

function hasPendingPlan(plan: PlanStep[] | undefined): boolean {
  return Boolean(plan?.some(step => step.status === "pending" || step.status === "in_progress"));
}

function planAllowsStop(
  plan: PlanStep[] | undefined,
  openQuestions: string[] | undefined,
  failedAttempts: unknown[] | undefined
): boolean {
  if (!plan || plan.length === 0) return true;
  if (hasPendingPlan(plan)) return false;
  const blocked = plan.filter(step => step.status === "blocked");
  if (blocked.length === 0) return true;
  // A blocked step counts as explained when it carries evidence or the state
  // records an open question / failed-attempt lesson explaining the block.
  const stateExplained = (openQuestions?.length ?? 0) > 0 || (failedAttempts?.length ?? 0) > 0;
  return blocked.every(step => (step.evidenceIds?.length ?? 0) > 0) || stateExplained;
}

/**
 * Escalates strategies on stagnation/loops, blocks cosmetic repeats of a
 * loop-detected call and stops the run with `stalled` only as a last resort:
 * strategy ladder exhausted, 2 no-progress windows empty, plan closed, and a
 * forced compaction + replan followed by another empty window.
 *
 * Interventions are gated: low window progressScore, confirmed loop (>= 2
 * independent signals), no new file/fact/test in the turn, cooldown >= 5
 * turns and at most 3 interventions per run.
 */
export class NextActionController {
  private readonly config: ControllerConfig;
  private strategyIndex = 0;
  private blockedCall: BlockedCall | undefined;
  private replanRequested = false;
  private turnsAfterReplan = 0;
  private readonly history: ProgressRecord[] = [];
  private interventionCount = 0;
  private lastInterventionTurn: number | undefined;
  private implicitTurn = -1;

  constructor(config: Partial<ControllerConfig> = {}) {
    this.config = { ...DEFAULT_CONTROLLER_CONFIG, ...config };
  }

  /** Effective no-progress window; hard tasks get at least 12 turns. */
  effectiveWindowSize(): number {
    const base = Math.max(1, this.config.maxStepsWithoutProgress);
    return this.config.difficulty === "hard" ? Math.max(base, 12) : base;
  }

  observeProgress(update: ProgressUpdate, context: ControllerProgressContext = {}): ControllerDecision {
    const turn = this.resolveTurn(context.turn);
    this.recordProgress(turn, update);

    if (update.progressed) {
      this.blockedCall = undefined;
      this.replanRequested = false;
      this.turnsAfterReplan = 0;
      return { outcome: "none" };
    }

    const windowSize = this.effectiveWindowSize();
    const ladderExhausted = this.strategyIndex >= CONTROLLER_STRATEGIES.length;
    const pendingAndBudget = hasPendingPlan(context.plan) && context.hasBudgetLeft !== false;
    if (pendingAndBudget) {
      // Do not stop (or block plan steps) while pending plan steps and budget remain.
      return { outcome: "none" };
    }

    // `stalled` is the last resort: never trigger on the tracker's token-only
    // threshold before the turn window is reached.
    if (update.stepsWithoutProgress < windowSize) return { outcome: "none" };

    if (!ladderExhausted) {
      if (!this.canIntervene(turn) || !this.progressGateAllows(turn, context)) return { outcome: "none" };
      const decision = this.intervene(
        `no progress for ${update.stepsWithoutProgress} step(s) without a new fact, file, plan step, test or diff`
      );
      if (decision.outcome === "intervene") this.noteIntervention(turn);
      if (decision.strategy === "block_and_compact") {
        this.replanRequested = true;
        this.turnsAfterReplan = 0;
      }
      return decision;
    }

    if (!this.replanRequested) {
      if (!this.canIntervene(turn) || !this.progressGateAllows(turn, context)) return { outcome: "none" };
      // Ladder already exhausted: issue the forced compaction + replan now.
      const decision = this.intervene(
        `no progress for ${update.stepsWithoutProgress} step(s) without a new fact, file, plan step, test or diff`
      );
      if (decision.outcome === "intervene") this.noteIntervention(turn);
      this.replanRequested = true;
      this.turnsAfterReplan = 0;
      return decision;
    }

    this.turnsAfterReplan++;
    const requiredSteps = windowSize * Math.max(2, this.config.maxCriticalWindows);
    const nextWindowEmpty = this.turnsAfterReplan >= windowSize;
    const planClosed = planAllowsStop(context.plan, context.openQuestions, context.failedAttempts);
    if (
      update.stepsWithoutProgress >= requiredSteps &&
      nextWindowEmpty &&
      planClosed
    ) {
      return {
        outcome: "stop_stalled",
        message:
          `Stopped (stalled): no progress for ${update.stepsWithoutProgress} steps, ` +
          `strategy ladder exhausted, compaction+replan followed by an empty window of ${windowSize} steps.`
      };
    }
    return { outcome: "none" };
  }

  observeLoop(loop: LoopDetectionResult, call?: ControllerCall, context: ControllerProgressContext = {}): ControllerDecision {
    const turn = this.resolveTurn(context.turn);
    if (!this.loopConfirmed(loop)) return { outcome: "none" };
    if (!this.progressGateAllows(turn, context)) return { outcome: "none" };
    if (!this.canIntervene(turn)) return { outcome: "none" };
    const decision = this.intervene(`${loop.type} loop: ${loop.evidence.join("; ")}`, call?.name);
    if (decision.outcome === "intervene") {
      this.noteIntervention(turn);
      if (decision.strategy === "block_and_compact") {
        this.replanRequested = true;
        this.turnsAfterReplan = 0;
      }
      if (call) {
        const target = parseCallTarget(call.name, call.args);
        this.blockedCall = {
          key: callKey(call.name, call.args),
          name: call.name,
          args: call.args,
          ...(target.path ? { path: target.path } : {}),
          ...(target.range ? { range: target.range } : {})
        };
      }
    }
    return decision;
  }

  /** Returns a reason when the call repeats a loop-detected call with cosmetic drift only. */
  checkToolCall(name: string, args: string): string | undefined {
    if (!this.blockedCall) return undefined;
    if (callKey(name, args) !== this.blockedCall.key) {
      this.blockedCall = undefined;
      return undefined;
    }
    if (name === "read_file") {
      const target = parseCallTarget(name, args);
      if (target.path && this.blockedCall.path && target.path !== this.blockedCall.path) {
        this.blockedCall = undefined;
        return undefined;
      }
      if (!rangesOverlap(this.blockedCall.range, target.range)) {
        this.blockedCall = undefined;
        return undefined;
      }
    }
    // Exact repeats stay with the persisted loop guard, which stops the run as failed.
    if (name === this.blockedCall.name && args === this.blockedCall.args) return undefined;
    return (
      `Blocked: tool "${name}" repeats a detected loop with only cosmetic parameter changes. ` +
      "Choose a different tool or a genuinely different target."
    );
  }

  private resolveTurn(turn: number | undefined): number {
    if (typeof turn === "number" && Number.isFinite(turn)) {
      this.implicitTurn = Math.max(this.implicitTurn, turn);
      return turn;
    }
    return ++this.implicitTurn;
  }

  private recordProgress(turn: number, update: ProgressUpdate): void {
    this.history.push({
      turn,
      progressScore: update.progressScore,
      progressed: update.progressed,
      signals: update.signals
    });
    const cutoff = turn - this.effectiveWindowSize() * 3;
    while (this.history.length > 100 || (this.history.length > 0 && this.history[0]!.turn < cutoff)) {
      this.history.shift();
    }
  }

  private windowRecords(turn: number): ProgressRecord[] {
    const windowSize = this.effectiveWindowSize();
    return this.history.filter(record => record.turn <= turn && record.turn > turn - windowSize);
  }

  private hasProgressInWindow(turn: number): boolean {
    return this.windowRecords(turn).some(record =>
      record.progressed || record.progressScore > 0 || hasAnySignal(record.signals)
    );
  }

  private windowProgressScore(turn: number): number {
    const records = this.windowRecords(turn);
    if (records.length === 0) return 0;
    return records.reduce((sum, record) => sum + record.progressScore, 0) / records.length;
  }

  private progressGateAllows(turn: number, context: ControllerProgressContext): boolean {
    if (hasAnySignal(context.currentSignals)) return false;
    if (this.hasProgressInWindow(turn)) return false;
    const threshold = this.config.progressScoreThreshold ?? 0.1;
    return this.windowProgressScore(turn) < threshold;
  }

  private loopConfirmed(loop: LoopDetectionResult): boolean {
    return Array.isArray(loop.signals) && loop.signals.length >= 2;
  }

  private canIntervene(turn: number): boolean {
    const cap = this.config.maxInterventions ?? 3;
    if (this.interventionCount >= cap) return false;
    const cooldown = this.config.cooldownTurns ?? 5;
    if (this.lastInterventionTurn !== undefined && turn - this.lastInterventionTurn < cooldown) return false;
    return true;
  }

  private noteIntervention(turn: number): void {
    this.interventionCount++;
    this.lastInterventionTurn = turn;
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
          failedAttempt: {
            action: tool,
            approach: "repeat the same tool",
            reason,
            lesson: `Repeating ${tool} without new information makes no progress; switch to a different tool and keep existing knowledge.`
          },
          nextAction: `Change strategy: use a different tool than ${tool}. Do not retry the same call with altered parameters.`,
          message: `Strategy change (${reason}): switch to a different tool than ${tool}.`
        };
      case "narrow_scope":
        return {
          outcome: "intervene",
          strategy,
          failedAttempt: {
            action: tool,
            approach: "repeat the same scope",
            reason,
            lesson: `Repeating ${tool} at the same scope makes no progress; narrow the scope and keep inspected files.`
          },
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
          failedAttempt: {
            action: tool,
            approach: "continue without progress",
            reason,
            lesson: `The current approach via ${tool} is stuck; keep inspected files and plan, compact and re-plan.`
          },
          openQuestion: `Stuck without progress (${reason}): which different approach should be taken?`,
          forceCompaction: true,
          nextAction: `Marked blocked (${reason}); re-plan from the compacted state with a different approach.`,
          message: `Strategy change (${reason}): the step is marked blocked, an open question is recorded and context will be compacted.`
        };
    }
  }
}

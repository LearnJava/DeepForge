import type { TaskState } from "../task/types.js";

export interface ProgressConfig {
  enabled: boolean;
  maxStepsWithoutProgress: number;
  maxTokensWithoutProgress: number;
}

export const DEFAULT_PROGRESS_CONFIG: ProgressConfig = {
  enabled: true,
  maxStepsWithoutProgress: 6,
  maxTokensWithoutProgress: 20_000
};

export interface ProgressSignals {
  newFacts: number;
  newFiles: number;
  resolvedHypotheses: number;
  planCompleted: number;
  testResultChanges: number;
  diffChanges: number;
}

export interface ProgressObservation {
  state: TaskState;
  /** Fingerprint of the current workspace diff; omitted when unavailable. */
  diff?: string;
  /** Tokens consumed since the previous observation. */
  tokens?: number;
}

export interface ProgressUpdate {
  progressScore: number;
  signals: ProgressSignals;
  progressed: boolean;
  stalled: boolean;
  stepsWithoutProgress: number;
  tokensWithoutProgress: number;
}

interface Snapshot {
  facts: Set<string>;
  files: Set<string>;
  hypotheses: Map<string, string>;
  plan: Map<string, string>;
  tests: Map<string, string>;
  diff: string | undefined;
}

function snapshot(state: TaskState, diff: string | undefined): Snapshot {
  return {
    facts: new Set(state.verifiedFacts.map(f => `${f.claim}\0${f.evidenceId}`)),
    files: new Set(state.inspectedFiles.map(f => f.path)),
    hypotheses: new Map(state.openHypotheses.map(h => [h.claim, h.status])),
    plan: new Map(state.plan.map(s => [s.id, s.status])),
    tests: new Map(state.testResults.map(t => [t.command, `${t.result}\0${t.summary}`])),
    diff
  };
}

function emptySignals(): ProgressSignals {
  return {
    newFacts: 0,
    newFiles: 0,
    resolvedHypotheses: 0,
    planCompleted: 0,
    testResultChanges: 0,
    diffChanges: 0
  };
}

/**
 * Tracks real progress signals between turns and detects stagnation.
 * The first observation only establishes the baseline snapshot.
 */
export class ProgressTracker {
  private prev: Snapshot | undefined;
  private stepsWithoutProgress = 0;
  private tokensWithoutProgress = 0;
  private stalled = false;

  constructor(private readonly config: ProgressConfig = DEFAULT_PROGRESS_CONFIG) {}

  observe(input: ProgressObservation): ProgressUpdate {
    const next = snapshot(input.state, input.diff);
    if (!this.prev) {
      this.prev = next;
      return {
        progressScore: 0,
        signals: emptySignals(),
        progressed: false,
        stalled: false,
        stepsWithoutProgress: 0,
        tokensWithoutProgress: 0
      };
    }

    const signals = emptySignals();
    for (const fact of next.facts) if (!this.prev.facts.has(fact)) signals.newFacts++;
    for (const file of next.files) if (!this.prev.files.has(file)) signals.newFiles++;
    for (const [claim, status] of next.hypotheses) {
      if (status !== "open" && this.prev.hypotheses.get(claim) !== status) signals.resolvedHypotheses++;
    }
    for (const [id, status] of next.plan) {
      if (status === "completed" && this.prev.plan.get(id) !== "completed") signals.planCompleted++;
    }
    for (const [command, signature] of next.tests) {
      if (this.prev.tests.get(command) !== signature) signals.testResultChanges++;
    }
    if (this.prev.diff !== next.diff) signals.diffChanges++;

    // Resolved hypotheses are a real signal but the plan formula has no term
    // for them, so the score stays literal and only stall reset counts them.
    const progressScore = Math.min(
      1,
      (signals.newFacts * 2 +
        signals.newFiles +
        signals.planCompleted * 3 +
        signals.testResultChanges * 2 +
        signals.diffChanges) /
        10
    );
    const progressed =
      signals.newFacts +
        signals.newFiles +
        signals.resolvedHypotheses +
        signals.planCompleted +
        signals.testResultChanges +
        signals.diffChanges >
      0;

    const tokens = Math.max(0, input.tokens ?? 0);
    if (progressed) {
      this.stepsWithoutProgress = 0;
      this.tokensWithoutProgress = 0;
      this.stalled = false;
    } else {
      this.stepsWithoutProgress++;
      this.tokensWithoutProgress += tokens;
      if (
        this.stepsWithoutProgress >= this.config.maxStepsWithoutProgress ||
        this.tokensWithoutProgress >= this.config.maxTokensWithoutProgress
      ) {
        this.stalled = true;
      }
    }
    this.prev = next;

    return {
      progressScore,
      signals,
      progressed,
      stalled: this.stalled,
      stepsWithoutProgress: this.stepsWithoutProgress,
      tokensWithoutProgress: this.tokensWithoutProgress
    };
  }
}

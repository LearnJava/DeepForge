import { it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAcceptance, renderAcceptanceReport, writeAcceptanceReport, type GateOutcome, type GatesConfig, type TraceEventLike } from "../src/benchmark/acceptance.js";
import type { BenchmarkMetrics, BenchmarkReport, TaskRunResult } from "../src/benchmark/report.js";

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GATES = JSON.parse(await fs.readFile(path.join(REPO_ROOT, "benchmarks", "gates.json"), "utf8")) as GatesConfig;

type MetricOverride = Partial<Omit<BenchmarkMetrics, "tokens" | "success" | "taskId">> & { tokens?: Partial<BenchmarkMetrics["tokens"]> };

interface TaskSpec {
  id: string;
  difficulty: "small" | "medium" | "hard";
  success?: boolean;
  metrics?: MetricOverride;
}

function report(tag: string, specs: TaskSpec[]): BenchmarkReport {
  const results: TaskRunResult[] = specs.map(s => {
    const success = s.success ?? true;
    const m = s.metrics ?? {};
    const { tokens: tokenOverride, ...rest } = m;
    const metrics: BenchmarkMetrics = {
      taskId: s.id,
      success,
      costUsd: null,
      requests: 5,
      toolCalls: 5,
      repeatedActions: 0,
      latencyMs: 1000,
      regression: false,
      filesRead: 2,
      filesModified: 1,
      testRuns: 2,
      stepsToCompletion: 5,
      contextCompactions: 0,
      reReadRatio: 0,
      falseCompletion: false,
      noProgressTokenShare: 0,
      falseInterventions: 0,
      errors: [],
      ...rest,
      tokens: { in: tokenOverride?.in ?? 100, out: tokenOverride?.out ?? 20, cached: tokenOverride?.cached ?? 0 }
    };
    return {
      taskId: s.id,
      difficulty: s.difficulty,
      status: success ? "completed" : "max_turns_reached",
      success,
      metrics,
      preChecks: [],
      postChecks: [],
      sessionId: `sess-${s.id}`,
      workspace: "/tmp/ws",
      wallClockMs: 1000
    };
  });
  return { tag, date: "2026-12-16T00:00:00.000Z", node: process.version, results };
}

const TRACES: TraceEventLike[] = [
  { type: "taskstate.updated", payload: {} },
  { type: "context.compacted", payload: {} },
  { type: "resume", payload: {} }
];

const PROBES = { resumeReReadRatioMax: 0.05, compactionRecall: "10/10", corruptStateFailsSafe: true };

function shared(candidateSpec: TaskSpec[], overrides: Partial<{ baseline: BenchmarkReport[]; traces: TraceEventLike[]; probes: Record<string, unknown> }> = {}) {
  const baseline = overrides.baseline ?? [
    report("run-1", [
      { id: "small-01", difficulty: "small", metrics: { repeatedActions: 2, reReadRatio: 0.2 } },
      { id: "medium-01", difficulty: "medium", metrics: { repeatedActions: 2, reReadRatio: 0.2 } }
    ]),
    report("run-2", [
      { id: "small-01", difficulty: "small", metrics: { repeatedActions: 2, reReadRatio: 0.2 } },
      { id: "medium-01", difficulty: "medium", metrics: { repeatedActions: 2, reReadRatio: 0.2 } }
    ])
  ];
  const candidate = [report("run-1", candidateSpec), report("run-2", candidateSpec), report("run-3", candidateSpec)];
  return { stage: "3", gates: GATES, baseline, candidate, traces: overrides.traces ?? TRACES, probes: overrides.probes ?? PROBES };
}

const goodCandidate: TaskSpec[] = [
  { id: "small-01", difficulty: "small", metrics: { repeatedActions: 1, reReadRatio: 0.1 } },
  { id: "medium-01", difficulty: "medium", metrics: { repeatedActions: 1, reReadRatio: 0.1 } }
];

function outcome(outcomes: GateOutcome[], id: string): GateOutcome {
  const found = outcomes.find(o => o.id === id);
  assert.ok(found, `missing gate outcome ${id}`);
  return found;
}

it("passes when all gates met", async () => {
  const verdict = runAcceptance(shared(goodCandidate));
  assert.equal(verdict.passed, true, JSON.stringify(verdict.outcomes.filter(o => !o.passed)));
  assert.equal(verdict.outcomes.every(o => o.passed), true);
  assert.equal(outcome(verdict.outcomes, "repeatedActionsDelta").passed, true);
  assert.equal(outcome(verdict.outcomes, "smallSuccess").passed, true);
  assert.equal(outcome(verdict.outcomes, "taskstate.updated").passed, true);
  assert.equal(outcome(verdict.outcomes, "per-task-veto").passed, true);
  assert.match(renderAcceptanceReport(verdict), /\*\*Verdict: PASS\*\*/);
  const dir = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-acceptance-"));
  const out = await writeAcceptanceReport(verdict, path.join(dir, "REPORT.md"));
  assert.match(await fs.readFile(out, "utf8"), /Stage 3/);
});

it("fails on per-task veto", () => {
  const broken = goodCandidate.map(s => s.id === "small-01" ? { ...s, success: false } : s);
  const verdict = runAcceptance(shared(broken));
  assert.equal(verdict.passed, false);
  const veto = outcome(verdict.outcomes, "small-01");
  assert.equal(veto.category, "veto");
  assert.equal(veto.passed, false);
  assert.match(veto.detail, /baseline/);
});

it("fails when delta within noise band", () => {
  const gates: GatesConfig = {
    runsPerTask: 3,
    noiseBandFromBaselineDoubleRun: true,
    stages: { "3": { targets: { repeatedActionsDelta: "<0 beyond noise" } } }
  };
  const baseline = [
    report("run-1", [{ id: "small-01", difficulty: "small", metrics: { repeatedActions: 2 } }]),
    report("run-2", [{ id: "small-01", difficulty: "small", metrics: { repeatedActions: 4 } }])
  ];
  const cand = report("run-1", [{ id: "small-01", difficulty: "small", metrics: { repeatedActions: 2 } }]);
  const verdict = runAcceptance({
    stage: "3", gates, baseline, candidate: [cand, cand, cand], traces: [], probes: {}
  });
  assert.equal(verdict.passed, false);
  const target = outcome(verdict.outcomes, "repeatedActionsDelta");
  assert.equal(target.passed, false);
  assert.match(target.detail, /within noise band/);
});

it("fails on missing wiring events", () => {
  const traces = TRACES.filter(t => t.type !== "context.compacted");
  const verdict = runAcceptance(shared(goodCandidate, { traces }));
  assert.equal(verdict.passed, false);
  const wiring = outcome(verdict.outcomes, "context.compacted");
  assert.equal(wiring.category, "wiring");
  assert.equal(wiring.passed, false);
  assert.match(wiring.detail, /missing/);
});

it("detects metric gaming via guard", () => {
  const gates: GatesConfig = {
    runsPerTask: 3,
    noiseBandFromBaselineDoubleRun: true,
    stages: { "3": { targets: { tokens: "<baseline" }, guards: { successRate: ">=baseline" } } }
  };
  const baseline = [
    report("run-1", [
      { id: "small-01", difficulty: "small", metrics: { tokens: { in: 500, out: 100 } } },
      { id: "medium-01", difficulty: "medium", metrics: { tokens: { in: 500, out: 100 } } }
    ]),
    report("run-2", [
      { id: "small-01", difficulty: "small", metrics: { tokens: { in: 500, out: 100 } } },
      { id: "medium-01", difficulty: "medium", metrics: { tokens: { in: 500, out: 100 } } }
    ])
  ];
  // Tokens drop, but one task silently fails — guard must reject the "win".
  const cand = report("run-1", [
    { id: "small-01", difficulty: "small", success: false, metrics: { tokens: { in: 250, out: 50 } } },
    { id: "medium-01", difficulty: "medium", metrics: { tokens: { in: 250, out: 50 } } }
  ]);
  const verdict = runAcceptance({
    stage: "3", gates, baseline, candidate: [cand, cand, cand], traces: [], probes: {}
  });
  assert.equal(verdict.passed, false);
  assert.equal(outcome(verdict.outcomes, "tokens").passed, true, "target alone looks improved");
  const guard = outcome(verdict.outcomes, "successRate");
  assert.equal(guard.category, "guard");
  assert.equal(guard.passed, false);
});

it("fails on unmet or missing probes", () => {
  const gates: GatesConfig = {
    runsPerTask: 3,
    stages: { "3": { probes: { corruptStateFailsSafe: true, resumeReReadRatioMax: 0.20 } } }
  };
  const empty = runAcceptance({ stage: "3", gates, baseline: [], candidate: [], traces: [], probes: {} });
  assert.equal(empty.passed, false);
  assert.equal(outcome(empty.outcomes, "corruptStateFailsSafe").passed, false);
  const unmet = runAcceptance({ stage: "3", gates, baseline: [], candidate: [], traces: [], probes: { corruptStateFailsSafe: false, resumeReReadRatioMax: 0.5 } });
  assert.equal(unmet.passed, false);
  assert.equal(outcome(unmet.outcomes, "resumeReReadRatioMax").passed, false);
  const met = runAcceptance({ stage: "3", gates, baseline: [], candidate: [], traces: [], probes: { corruptStateFailsSafe: true, resumeReReadRatioMax: 0.1 } });
  assert.equal(met.passed, true);
});

it("delta inside noise band is not a FAIL", () => {
  const gates: GatesConfig = {
    runsPerTask: 3,
    noiseBandFromBaselineDoubleRun: true,
    stages: { "5": { targets: { noProgressTokenShareDelta: "< 0" } } }
  };
  const shares = [0.41, 0.8133, 0.5];
  const baseline = shares.map((share, i) =>
    report(`run-${i + 1}`, [{ id: "small-01", difficulty: "small", metrics: { noProgressTokenShare: share } }])
  );
  const cand = [0, 1, 2].map(i =>
    report(`cand-${i + 1}`, [{ id: "small-01", difficulty: "small", metrics: { noProgressTokenShare: 0.5093 } }])
  );
  const verdict = runAcceptance({ stage: "5", gates, baseline, candidate: cand, traces: [], probes: {} });
  const target = outcome(verdict.outcomes, "noProgressTokenShareDelta");
  assert.equal(target.passed, true, target.detail);
  assert.match(target.detail, /within noise band/);
});

it("derives strategyChangeAfterLoop from loop.detected followed by a different call", () => {
  const gates: GatesConfig = {
    runsPerTask: 3,
    stages: { "5": { wiring: ["loop.detected", "strategyChangeAfterLoop"] } }
  };
  const loop = { type: "loop.detected", sessionId: "s", payload: { controllerStrategy: "record_lesson", nextAction: "change", callKey: "read_file:{\"path\":\"a\"}" } };
  const same = { type: "tool.called", sessionId: "s", payload: { callKey: "read_file:{\"path\":\"a\"}" } };
  const different = { type: "tool.called", sessionId: "s", payload: { callKey: "run_command:{\"command\":\"test\"}" } };
  const failed = runAcceptance({ stage: "5", gates, baseline: [], candidate: [], traces: [loop, same], probes: {} });
  assert.equal(outcome(failed.outcomes, "strategyChangeAfterLoop").passed, false);
  const passed = runAcceptance({ stage: "5", gates, baseline: [], candidate: [], traces: [loop, same, different], probes: {} });
  assert.equal(outcome(passed.outcomes, "strategyChangeAfterLoop").passed, true);
});

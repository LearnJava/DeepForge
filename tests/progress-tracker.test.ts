import { test } from "node:test";
import assert from "node:assert/strict";
import { emptyTaskState, type TaskState } from "../src/task/types.js";
import { ProgressTracker } from "../src/progress/tracker.js";
import { loadConfig } from "../src/config.js";
import { makeAgent, ScriptedProvider, tempWorkspace, toolCallResult, textResult, fakeTool } from "./helpers.js";
import { readTrace } from "../src/observability/trace.js";
import { SessionStore } from "../src/storage/session-store.js";

function stateWith(patch: Partial<TaskState>): TaskState {
  return { ...emptyTaskState("goal"), ...patch };
}

test("counts only real signals", () => {
  const tracker = new ProgressTracker();
  tracker.observe({ state: stateWith({}) });
  const update = tracker.observe({
    state: stateWith({
      inspectedFiles: [
        { path: "src/a.ts", reason: "read_file", finding: "x", relevance: "primary", hash: "h1", lastReadAt: 1 }
      ],
      verifiedFacts: [{ claim: "a works", evidenceId: "ev_1", at: 1 }],
      openHypotheses: [{ claim: "b works", test: "t", status: "confirmed" }],
      plan: [{ id: "p1", description: "step", status: "completed", evidenceIds: [] }],
      testResults: [{ command: "npm test", result: "pass", summary: "ok", at: 1, evidenceId: "ev_2" }]
    }),
    diff: "diff-1"
  });
  assert.deepEqual(update.signals, {
    newFacts: 1,
    newFiles: 1,
    resolvedHypotheses: 1,
    planCompleted: 1,
    testResultChanges: 1,
    diffChanges: 1
  });
  assert.equal(update.progressed, true);
  assert.equal(update.stalled, false);
});

test("re-read is not progress", () => {
  const tracker = new ProgressTracker();
  const first = stateWith({
    inspectedFiles: [
      { path: "src/a.ts", reason: "read_file", finding: "x", relevance: "primary", hash: "h1", lastReadAt: 1 }
    ],
    verifiedFacts: [{ claim: "a works", evidenceId: "ev_1", at: 1 }]
  });
  tracker.observe({ state: first });
  const reread = tracker.observe({
    state: stateWith({
      inspectedFiles: [
        { path: "src/a.ts", reason: "read_file", finding: "x", relevance: "primary", hash: "h2", lastReadAt: 2 }
      ],
      verifiedFacts: [{ claim: "a works", evidenceId: "ev_1", at: 1 }],
      nextAction: "paraphrased next action",
      decisions: [{ text: "paraphrase", reason: "same", at: 2 }]
    })
  });
  assert.equal(reread.progressed, false);
  assert.equal(reread.progressScore, 0);
  assert.equal(reread.signals.newFiles, 0);
  assert.equal(reread.signals.newFacts, 0);
});

test("score formula", () => {
  const tracker = new ProgressTracker();
  tracker.observe({ state: stateWith({}) });
  const partial = tracker.observe({
    state: stateWith({
      inspectedFiles: [
        { path: "src/a.ts", reason: "read_file", finding: "", relevance: "supporting", hash: "h", lastReadAt: 1 }
      ],
      verifiedFacts: [{ claim: "fact", evidenceId: "ev_1", at: 1 }]
    })
  });
  assert.equal(partial.progressScore, 0.3);

  const capped = new ProgressTracker();
  capped.observe({ state: stateWith({}) });
  const full = capped.observe({
    state: stateWith({
      inspectedFiles: [
        { path: "src/a.ts", reason: "read_file", finding: "", relevance: "supporting", hash: "h", lastReadAt: 1 }
      ],
      verifiedFacts: [
        { claim: "f1", evidenceId: "ev_1", at: 1 },
        { claim: "f2", evidenceId: "ev_2", at: 1 }
      ],
      plan: [
        { id: "p1", description: "step", status: "completed", evidenceIds: [] },
        { id: "p2", description: "step", status: "completed", evidenceIds: [] }
      ],
      testResults: [{ command: "npm test", result: "pass", summary: "ok", at: 1, evidenceId: "ev_3" }]
    }),
    diff: "d1"
  });
  assert.equal(full.progressScore, 1);
});

test("stall after N steps", () => {
  const tracker = new ProgressTracker({
    enabled: true,
    maxStepsWithoutProgress: 3,
    maxTokensWithoutProgress: 100_000
  });
  const state = stateWith({});
  tracker.observe({ state });
  const first = tracker.observe({ state });
  const second = tracker.observe({ state });
  const third = tracker.observe({ state });
  assert.equal(first.stalled, false);
  assert.equal(second.stalled, false);
  assert.equal(third.stalled, true);
  assert.equal(third.stepsWithoutProgress, 3);

  const recovered = tracker.observe({
    state: stateWith({
      verifiedFacts: [{ claim: "new", evidenceId: "ev_9", at: 1 }]
    })
  });
  assert.equal(recovered.stalled, false);
  assert.equal(recovered.stepsWithoutProgress, 0);
});

test("stall on token budget", () => {
  const tracker = new ProgressTracker({
    enabled: true,
    maxStepsWithoutProgress: 100,
    maxTokensWithoutProgress: 1000
  });
  const state = stateWith({});
  tracker.observe({ state });
  const update = tracker.observe({ state, tokens: 1000 });
  assert.equal(update.stalled, true);
  assert.equal(update.tokensWithoutProgress, 1000);
});

test("Agent.run emits progressScore per turn and progress.stalled", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    toolCallResult([{ id: "c2", name: "echo", arguments: "{\"x\":1}" }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [fakeTool("echo")],
    traceEnabled: true,
    progress: { enabled: true, maxStepsWithoutProgress: 2, maxTokensWithoutProgress: 20_000 }
  });
  const result = await agent.run("task", "progress-run");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("progress-run", "trace.jsonl"));
  const updated = events.filter(e => e.type === "progress.updated");
  assert.ok(updated.length >= 2);
  assert.ok(updated.every(e => typeof e.payload.progressScore === "number"));
  const stalled = events.filter(e => e.type === "progress.stalled");
  assert.equal(stalled.length, 1);
  assert.equal(stalled[0]!.payload.stepsWithoutProgress, 2);
});

test("loads progress config from env with defaults", () => {
  const saved = {
    enabled: process.env.DEEPFORGE_PROGRESS_ENABLED,
    controller: process.env.DEEPFORGE_PROGRESS_CONTROLLER_ENABLED,
    difficulty: process.env.DEEPFORGE_TASK_DIFFICULTY,
    steps: process.env.DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS,
    tokens: process.env.DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS,
    loopWindow: process.env.DEEPFORGE_PROGRESS_LOOP_WINDOW,
    similarity: process.env.DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD,
    revisit: process.env.DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT
  };
  try {
    delete process.env.DEEPFORGE_PROGRESS_ENABLED;
    delete process.env.DEEPFORGE_PROGRESS_CONTROLLER_ENABLED;
    delete process.env.DEEPFORGE_TASK_DIFFICULTY;
    delete process.env.DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS;
    delete process.env.DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS;
    delete process.env.DEEPFORGE_PROGRESS_LOOP_WINDOW;
    delete process.env.DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD;
    delete process.env.DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT;
    const defaults = loadConfig();
    assert.deepEqual(defaults.progress, {
      enabled: true,
      controllerEnabled: true,
      difficulty: "medium",
      maxStepsWithoutProgress: 6,
      maxTokensWithoutProgress: 20_000,
      loopWindow: 6,
      similarityThreshold: 0.8,
      maxRevisitCount: 3
    });
    process.env.DEEPFORGE_PROGRESS_ENABLED = "false";
    process.env.DEEPFORGE_PROGRESS_CONTROLLER_ENABLED = "false";
    process.env.DEEPFORGE_TASK_DIFFICULTY = "hard";
    process.env.DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS = "4";
    process.env.DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS = "5000";
    process.env.DEEPFORGE_PROGRESS_LOOP_WINDOW = "8";
    process.env.DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD = "0.9";
    process.env.DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT = "5";
    const custom = loadConfig();
    assert.deepEqual(custom.progress, {
      enabled: false,
      controllerEnabled: false,
      difficulty: "hard",
      maxStepsWithoutProgress: 4,
      maxTokensWithoutProgress: 5000,
      loopWindow: 8,
      similarityThreshold: 0.9,
      maxRevisitCount: 5
    });
  } finally {
    for (const [key, value] of [
      ["DEEPFORGE_PROGRESS_ENABLED", saved.enabled],
      ["DEEPFORGE_PROGRESS_CONTROLLER_ENABLED", saved.controller],
      ["DEEPFORGE_TASK_DIFFICULTY", saved.difficulty],
      ["DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS", saved.steps],
      ["DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS", saved.tokens],
      ["DEEPFORGE_PROGRESS_LOOP_WINDOW", saved.loopWindow],
      ["DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD", saved.similarity],
      ["DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT", saved.revisit]
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { NextActionController } from "../src/progress/controller.js";
import type { ProgressUpdate } from "../src/progress/tracker.js";
import { createFsTools } from "../src/tools/fs-tools.js";
import { readTrace } from "../src/observability/trace.js";
import { SessionStore } from "../src/storage/session-store.js";
import { TaskStore } from "../src/task/store.js";
import { emptyTaskState } from "../src/task/types.js";
import { makeAgent, ScriptedProvider, tempWorkspace, fakeTool, textResult, toolCallResult } from "./helpers.js";

function stalled(steps: number): ProgressUpdate {
  return {
    progressScore: 0,
    signals: {
      newFacts: 0,
      newFiles: 0,
      resolvedHypotheses: 0,
      planCompleted: 0,
      testResultChanges: 0,
      diffChanges: 0
    },
    progressed: false,
    stalled: true,
    stepsWithoutProgress: steps,
    tokensWithoutProgress: 0
  };
}

function progressed(steps = 1): ProgressUpdate {
  return {
    progressScore: 0.1,
    signals: {
      newFacts: 0,
      newFiles: 1,
      resolvedHypotheses: 0,
      planCompleted: 0,
      testResultChanges: 0,
      diffChanges: 0
    },
    progressed: true,
    stalled: false,
    stepsWithoutProgress: steps,
    tokensWithoutProgress: 0
  };
}

const loopResult = {
  type: "semantic" as const,
  confidence: 0.95,
  evidence: ["similar call"],
  signals: ["same-tool", "similarity>=0.8"],
  suggestedStrategy: "switch_tool"
};

test("changes strategy on stall", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 3 });
  const first = controller.observeProgress(stalled(3), { turn: 0 });
  assert.equal(first.outcome, "intervene");
  assert.equal(first.strategy, "switch_tool");
  assert.ok(first.nextAction);

  const second = controller.observeProgress(stalled(4), { turn: 5 });
  assert.equal(second.outcome, "intervene");
  assert.equal(second.strategy, "narrow_scope");
  assert.notEqual(second.nextAction, first.nextAction);
  assert.notEqual(second.strategy, first.strategy);
});

test("records failed attempt lesson", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' }, { turn: 0 });
  controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' }, { turn: 5 });
  const decision = controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' }, { turn: 10 });
  assert.equal(decision.strategy, "record_lesson");
  assert.ok(decision.failedAttempt);
  assert.ok(decision.failedAttempt.lesson.length > 0);
  assert.ok(decision.failedAttempt.reason.includes("semantic"));
  assert.ok(decision.nextAction);
});

test("stalls only after strategy ladder exhausted", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 2, maxCriticalWindows: 2, maxInterventions: 10 });
  const first = controller.observeProgress(stalled(2), { turn: 0 });
  assert.equal(first.outcome, "intervene");
  assert.equal(first.strategy, "switch_tool");
  const second = controller.observeProgress(stalled(3), { turn: 5 });
  assert.equal(second.outcome, "intervene");
  assert.equal(second.strategy, "narrow_scope");
  const third = controller.observeProgress(stalled(4), { turn: 10 });
  assert.equal(third.outcome, "intervene");
  assert.equal(third.strategy, "record_lesson");
  const fourth = controller.observeProgress(stalled(5), { turn: 15 });
  assert.equal(fourth.outcome, "intervene");
  assert.equal(fourth.strategy, "block_and_compact");
  // next window after compaction+replan must be empty too
  const afterOne = controller.observeProgress(stalled(6), { turn: 20 });
  assert.equal(afterOne.outcome, "none");
  const stop = controller.observeProgress(stalled(7), { turn: 25 });
  assert.equal(stop.outcome, "stop_stalled");
  assert.match(stop.message ?? "", /stalled/i);
});

test("does not stall with pending plan steps and budget left", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 2, maxCriticalWindows: 2 });
  const plan = [
    { id: "p1", description: "fix root cause", status: "pending" as const, evidenceIds: [] },
    { id: "p2", description: "add test", status: "in_progress" as const, evidenceIds: [] }
  ];
  for (let steps = 2; steps <= 40; steps++) {
    const decision = controller.observeProgress(stalled(steps), { plan, hasBudgetLeft: true });
    assert.notEqual(decision.outcome, "stop_stalled", `must not stop at step ${steps} while plan is pending`);
  }
  // With budget gone the same pending plan no longer blocks the last-resort stop path.
  const controller2 = new NextActionController({ maxStepsWithoutProgress: 2, maxCriticalWindows: 2 });
  let stopped = false;
  for (let steps = 2; steps <= 20; steps++) {
    const d = controller2.observeProgress(stalled(steps), { plan, hasBudgetLeft: false });
    if (d.outcome === "stop_stalled") { stopped = true; break; }
  }
  assert.equal(stopped, false, "pending plan steps still block stop until closed");
});

test("hard difficulty uses wider no-progress window", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6, difficulty: "hard" });
  assert.equal(controller.effectiveWindowSize(), 12);
  assert.equal(controller.observeProgress(stalled(6)).outcome, "none");
  assert.equal(controller.observeProgress(stalled(11)).outcome, "none");
  const decision = controller.observeProgress(stalled(12));
  assert.equal(decision.outcome, "intervene");
  assert.equal(decision.strategy, "switch_tool");
});

test("forces compaction and replan before stalling", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 2, maxCriticalWindows: 2, maxInterventions: 10 });
  assert.equal(controller.observeProgress(stalled(2), { turn: 0 }).outcome, "intervene");
  assert.equal(controller.observeProgress(stalled(3), { turn: 5 }).outcome, "intervene");
  assert.equal(controller.observeProgress(stalled(4), { turn: 10 }).outcome, "intervene");
  const block = controller.observeProgress(stalled(5), { turn: 15 });
  assert.equal(block.outcome, "intervene");
  assert.equal(block.strategy, "block_and_compact");
  assert.equal(block.forceCompaction, true);
  assert.ok(block.openQuestion && block.openQuestion.length > 0);
  // A progress turn in the next window resets the replan; no stop.
  assert.equal(controller.observeProgress(progressed(), { turn: 20 }).outcome, "none");
  // The ladder is exhausted, so a fresh no-progress cycle re-issues compaction
  // and waits for another empty window before stopping.
  let sawFreshCompaction = false;
  let stopped = false;
  for (let steps = 2; steps <= 12; steps++) {
    const d = controller.observeProgress(stalled(steps), { turn: 25 + (steps - 2) * 5 });
    if (d.outcome === "intervene" && d.strategy === "block_and_compact" && d.forceCompaction) sawFreshCompaction = true;
    if (d.outcome === "stop_stalled") {
      assert.equal(sawFreshCompaction, true);
      stopped = true;
      break;
    }
  }
  assert.equal(sawFreshCompaction, true);
  assert.equal(stopped, true);
});

test("no cosmetic param drift", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  controller.observeLoop(loopResult, {
    name: "read_file",
    args: '{"path":"src/a.ts","offset":1,"limit":10}'
  }, { turn: 0 });
  // overlapping range + cosmetic key/case drift is blocked
  assert.ok(controller.checkToolCall("read_file", '{"limit":20,"path":"./SRC/A.TS","offset":5}'));
  assert.equal(controller.checkToolCall("read_file", '{"path":"src/b.ts"}'), undefined);
  assert.equal(controller.checkToolCall("search_text", '{"query":"a"}'), undefined);
});

test("distinct ranges are not parameter drift", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  controller.observeLoop(loopResult, {
    name: "read_file",
    args: '{"path":"src/a.ts","offset":1,"limit":10}'
  }, { turn: 0 });
  assert.equal(
    controller.checkToolCall("read_file", '{"path":"src/a.ts","offset":50,"limit":20}'),
    undefined,
    "a genuinely different non-overlapping range must not be blocked as cosmetic drift"
  );
});

test("Agent.run stops with stalled status after critical no-progress windows", async () => {
  const ws = await tempWorkspace();
  let n = 0;
  const provider = new ScriptedProvider([
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }])
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [fakeTool("echo")],
    traceEnabled: true,
    maxTurns: 10,
    progress: {
      enabled: true,
      maxStepsWithoutProgress: 1,
      maxTokensWithoutProgress: 100_000,
      maxInterventions: 10,
      cooldownTurns: 1
    }
  });
  const result = await agent.run("task", "controller-stall");
  assert.equal(result.status, "stalled");
  assert.match(result.answer, /stalled/i);
  const task = await new TaskStore(ws).loadTaskState("controller-stall");
  assert.equal(task.status, "ok");
  if (task.status === "ok") assert.ok(task.state.nextAction.length > 0);
});

test("no intervention when progress in window", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  assert.equal(controller.observeProgress(progressed(), { turn: 0 }).outcome, "none");
  const decision = controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' }, { turn: 1 });
  assert.equal(decision.outcome, "none");
});

test("no intervention on a turn with new file fact or test", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  const call = { name: "read_file", args: '{"path":"src/a.ts"}' };
  const noSignals = {
    progressScore: 0,
    signals: { newFacts: 0, newFiles: 0, resolvedHypotheses: 0, planCompleted: 0, testResultChanges: 0, diffChanges: 0 },
    progressed: false,
    stalled: false,
    stepsWithoutProgress: 0,
    tokensWithoutProgress: 0
  };
  for (const signals of [
    { ...noSignals.signals, newFiles: 1 },
    { ...noSignals.signals, newFacts: 1 },
    { ...noSignals.signals, testResultChanges: 1 }
  ]) {
    const decision = controller.observeLoop(loopResult, call, { turn: 0, currentSignals: signals });
    assert.equal(decision.outcome, "none", JSON.stringify(signals));
  }
});

test("respects cooldown", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6, cooldownTurns: 5, maxInterventions: 10 });
  const call = { name: "read_file", args: '{"path":"src/a.ts"}' };
  assert.equal(controller.observeLoop(loopResult, call, { turn: 0 }).outcome, "intervene");
  assert.equal(controller.observeLoop(loopResult, call, { turn: 4 }).outcome, "none");
  assert.equal(controller.observeLoop(loopResult, call, { turn: 5 }).outcome, "intervene");
});

test("caps interventions per run", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6, maxInterventions: 3, cooldownTurns: 0 });
  const call = { name: "read_file", args: '{"path":"src/a.ts"}' };
  assert.equal(controller.observeLoop(loopResult, call, { turn: 0 }).outcome, "intervene");
  assert.equal(controller.observeLoop(loopResult, call, { turn: 1 }).outcome, "intervene");
  assert.equal(controller.observeLoop(loopResult, call, { turn: 2 }).outcome, "intervene");
  assert.equal(controller.observeLoop(loopResult, call, { turn: 3 }).outcome, "none");
});

test("records failed attempt with lesson", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  const decision = controller.observeLoop(
    loopResult,
    { name: "read_file", args: '{"path":"src/a.ts"}' },
    { turn: 0 }
  );
  assert.equal(decision.outcome, "intervene");
  assert.ok(decision.failedAttempt);
  assert.ok(decision.failedAttempt.lesson.length > 0);
});

test("strategy change preserves plan and inspected files", async () => {
  const ws = await tempWorkspace();
  const store = new TaskStore(ws);
  const initial = {
    ...emptyTaskState("preserve knowledge"),
    plan: [{ id: "p1", description: "root cause", status: "in_progress" as const, evidenceIds: [] }],
    inspectedFiles: [{
      path: "a.txt",
      reason: "read_file",
      finding: "important anchor",
      relevance: "ruled-out" as const,
      hash: "h-old",
      lastReadAt: 1
    }]
  };
  await store.saveTaskState("strategy-preserve", initial);
  let n = 0;
  const provider = new ScriptedProvider([
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [fakeTool("echo")],
    traceEnabled: true,
    progress: {
      enabled: true,
      maxStepsWithoutProgress: 6,
      maxTokensWithoutProgress: 100_000,
      maxInterventions: 3,
      cooldownTurns: 1
    }
  });
  const result = await agent.run("task", "strategy-preserve");
  assert.equal(result.status, "completed");
  const loaded = await store.loadTaskState("strategy-preserve");
  assert.equal(loaded.status, "ok");
  if (loaded.status === "ok") {
    assert.deepEqual(loaded.state.plan, initial.plan);
    assert.equal(loaded.state.inspectedFiles.length, 1);
    assert.equal(loaded.state.inspectedFiles[0]!.path, "a.txt");
    assert.equal(loaded.state.inspectedFiles[0]!.hash, "h-old");
    assert.equal(loaded.state.inspectedFiles[0]!.relevance, "ruled-out");
    assert.ok(loaded.state.failedAttempts.length >= 1);
    assert.ok(loaded.state.failedAttempts[0]!.lesson.length > 0);
  }
});

test("blocks re-read of unchanged inspected file after strategy change", async () => {
  const ws = await tempWorkspace();
  await fs.writeFile(path.join(ws, "a.txt"), "alpha\nbeta\n");
  let n = 0;
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "r1", name: "read_file", arguments: JSON.stringify({ path: "a.txt" }) }]),
    () => toolCallResult([{ id: `e${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    () => toolCallResult([{ id: `e${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    toolCallResult([{ id: "r2", name: "read_file", arguments: JSON.stringify({ path: "a.txt" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [...createFsTools(), fakeTool("echo")],
    traceEnabled: true,
    progress: {
      enabled: true,
      maxStepsWithoutProgress: 1,
      maxTokensWithoutProgress: 100_000,
      maxInterventions: 10,
      cooldownTurns: 1
    }
  });
  const result = await agent.run("task", "strategy-reread");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("strategy-reread", "trace.jsonl"));
  assert.ok(events.some(e => typeof e.payload.controllerStrategy === "string"));
  const blocked = events.find(e => e.type === "file.cache_hit" && e.payload.blocked === true && e.payload.path === "a.txt");
  assert.ok(blocked, "second read of unchanged inspected file must be served from cache, not re-executed");
});

test("strategy change still allows reading a distinct range", async () => {
  const ws = await tempWorkspace();
  await fs.writeFile(path.join(ws, "a.txt"), Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n"));
  let n = 0;
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "r1", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 1, limit: 10 }) }]),
    () => toolCallResult([{ id: `e${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    toolCallResult([{ id: "r2", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 20, limit: 10 }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [...createFsTools(), fakeTool("echo")],
    traceEnabled: true,
    progress: {
      enabled: true,
      maxStepsWithoutProgress: 1,
      maxTokensWithoutProgress: 100_000,
      maxInterventions: 10,
      cooldownTurns: 1
    }
  });
  const result = await agent.run("task", "strategy-range");
  assert.equal(result.status, "completed");
  const toolMessages = provider.requests[3]!.messages.filter(m => m.role === "tool");
  const rangeResult = toolMessages[toolMessages.length - 1]!.content ?? "";
  assert.match(rangeResult, /line 20/);
  assert.doesNotMatch(rangeResult, /Not re-read/);
});

test("observe-only detects but does not intervene", async () => {
  const ws = await tempWorkspace();
  await fs.writeFile(path.join(ws, "a.txt"), Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n"));
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 1, limit: 10 }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 5, limit: 10 }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createFsTools(),
    traceEnabled: true,
    progress: {
      enabled: true,
      controllerEnabled: false,
      maxStepsWithoutProgress: 6,
      maxTokensWithoutProgress: 100_000
    }
  });
  const result = await agent.run("task", "observe-only");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("observe-only", "trace.jsonl"));
  const detected = events.filter(e => e.type === "loop.detected");
  assert.ok(detected.length >= 1);
  assert.ok(detected.every(e => e.payload.controllerStrategy === undefined && e.payload.nextAction === undefined));
  const task = await new TaskStore(ws).loadTaskState("observe-only");
  assert.equal(task.status, "ok");
  if (task.status === "ok") {
    assert.equal(task.state.failedAttempts.length, 0);
    assert.equal(task.state.nextAction, "");
  }
});

test("Agent.run records lesson and blocks cosmetic drift after loop.detected", async () => {
  const ws = await tempWorkspace();
  let n = 0;
  // Repeating a low-similarity tool with no TaskState progress trips the
  // semantic detector once the gate's window has no progress signals.
  const provider = new ScriptedProvider([
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    () => toolCallResult([{ id: `c${++n}`, name: "echo", arguments: JSON.stringify({ n }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [fakeTool("echo")],
    traceEnabled: true,
    progress: {
      enabled: true,
      maxStepsWithoutProgress: 6,
      maxTokensWithoutProgress: 100_000,
      maxInterventions: 10,
      cooldownTurns: 1
    }
  });
  const result = await agent.run("task", "controller-loop");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("controller-loop", "trace.jsonl"));
  const detected = events.filter(e => e.type === "loop.detected");
  assert.ok(detected.length >= 3);
  const interventions = detected.filter(e => typeof e.payload.controllerStrategy === "string");
  assert.ok(interventions.length >= 1);
  assert.ok(interventions.every(e => typeof e.payload.nextAction === "string"));
  assert.ok(detected.some(e => e.payload.controllerStrategy === "record_lesson"));
  const task = await new TaskStore(ws).loadTaskState("controller-loop");
  assert.equal(task.status, "ok");
  if (task.status === "ok") {
    assert.ok(task.state.failedAttempts.length >= 1);
    assert.ok(task.state.failedAttempts[0]!.lesson.length > 0);
    assert.ok(task.state.nextAction.length > 0);
  }
});

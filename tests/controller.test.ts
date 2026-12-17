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

const loopResult = {
  type: "semantic" as const,
  confidence: 0.95,
  evidence: ["similar call"],
  suggestedStrategy: "switch_tool"
};

test("changes strategy on stall", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 3 });
  const first = controller.observeProgress(stalled(3));
  assert.equal(first.outcome, "intervene");
  assert.equal(first.strategy, "switch_tool");
  assert.ok(first.nextAction);

  const second = controller.observeProgress(stalled(4));
  assert.equal(second.outcome, "intervene");
  assert.equal(second.strategy, "narrow_scope");
  assert.notEqual(second.nextAction, first.nextAction);
  assert.notEqual(second.strategy, first.strategy);
});

test("records failed attempt lesson", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' });
  controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' });
  const decision = controller.observeLoop(loopResult, { name: "read_file", args: '{"path":"src/a.ts"}' });
  assert.equal(decision.strategy, "record_lesson");
  assert.ok(decision.failedAttempt);
  assert.ok(decision.failedAttempt.lesson.length > 0);
  assert.ok(decision.failedAttempt.reason.includes("semantic"));
  assert.ok(decision.nextAction);
});

test("stops after 2 critical windows", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 2, maxCriticalWindows: 2 });
  assert.equal(controller.observeProgress(stalled(2)).outcome, "intervene");
  assert.equal(controller.observeProgress(stalled(3)).outcome, "intervene");
  const stop = controller.observeProgress(stalled(4));
  assert.equal(stop.outcome, "stop_stalled");
  assert.match(stop.message ?? "", /stalled/i);
});

test("no cosmetic param drift", () => {
  const controller = new NextActionController({ maxStepsWithoutProgress: 6 });
  controller.observeLoop(loopResult, {
    name: "read_file",
    args: '{"path":"src/a.ts","offset":1,"limit":10}'
  });
  assert.ok(controller.checkToolCall("read_file", '{"limit":20,"path":"./SRC/A.TS","offset":50}'));
  assert.equal(controller.checkToolCall("read_file", '{"path":"src/b.ts"}'), undefined);
  assert.equal(controller.checkToolCall("search_text", '{"query":"a"}'), undefined);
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
    progress: { enabled: true, maxStepsWithoutProgress: 1, maxTokensWithoutProgress: 100_000 }
  });
  const result = await agent.run("task", "controller-stall");
  assert.equal(result.status, "stalled");
  assert.match(result.answer, /stalled/i);
  const task = await new TaskStore(ws).loadTaskState("controller-stall");
  assert.equal(task.status, "ok");
  if (task.status === "ok") assert.ok(task.state.nextAction.length > 0);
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
  for (const name of ["a.txt", "b.txt", "c.txt"]) {
    await fs.writeFile(path.join(ws, name), Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n"));
  }
  const read = (id: string, file: string, offset: number) =>
    toolCallResult([{ id, name: "read_file", arguments: JSON.stringify({ path: file, offset, limit: 10 }) }]);
  const provider = new ScriptedProvider([
    read("c1", "a.txt", 1),
    read("c2", "a.txt", 5),
    read("c3", "b.txt", 1),
    read("c4", "b.txt", 5),
    read("c5", "c.txt", 1),
    read("c6", "c.txt", 5),
    read("c7", "c.txt", 15),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createFsTools(),
    traceEnabled: true
  });
  const result = await agent.run("task", "controller-loop");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("controller-loop", "trace.jsonl"));
  const detected = events.filter(e => e.type === "loop.detected");
  assert.ok(detected.length >= 3);
  assert.ok(detected.every(e => typeof e.payload.nextAction === "string"));
  assert.ok(detected.some(e => e.payload.controllerStrategy === "record_lesson"));
  const task = await new TaskStore(ws).loadTaskState("controller-loop");
  assert.equal(task.status, "ok");
  if (task.status === "ok") {
    assert.ok(task.state.failedAttempts.length >= 1);
    assert.ok(task.state.failedAttempts[0]!.lesson.length > 0);
    assert.ok(task.state.nextAction.length > 0);
  }
});

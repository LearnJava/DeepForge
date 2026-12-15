import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "../helpers.js";
import { SessionStore, emptyRuntimeState } from "../../src/storage/session-store.js";

const LOOP = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }]);

test("corrupt .state.json stops the run instead of resetting budget", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  const sessionId = "corrupt-state";
  // Seed a valid-looking session then corrupt its runtime state.
  await store.saveRuntimeState(sessionId, emptyRuntimeState());
  const stateFile = path.join(ws, ".deepforge", "sessions", `${sessionId}.state.json`);
  await fs.writeFile(stateFile, "{totally broken", "utf8");

  const provider = new ScriptedProvider([LOOP]);
  const { agent } = makeAgent({ provider, workspace: ws, store, budget: { maxRequests: 100 } });
  const result = await agent.run("task", sessionId, true);
  assert.equal(result.status, "failed");
  assert.match(result.answer, /corrupt/i);
  assert.equal(provider.requests.length, 0); // no model call was made
  // Corrupt file preserved as evidence.
  assert.equal(await fs.readFile(stateFile, "utf8"), "{totally broken");
});

test("budget totals accumulate across resume (persisted runtime state)", async () => {
  const ws = await tempWorkspace();
  const sessionId = "budget-persist";

  // Run 1: one request with heavy usage, then max_turns.
  const p1 = new ScriptedProvider([LOOP]);
  const heavy = { promptTokens: 900, completionTokens: 100 };
  const loopWithUsage = { ...LOOP, usage: heavy };
  const p1b = new ScriptedProvider([loopWithUsage]);
  void p1;
  const { agent: a1 } = makeAgent({
    provider: p1b, workspace: ws,
    budget: { maxTotalTokens: 100_000 }, maxTurns: 1
  });
  await a1.run("task", sessionId);

  // Run 2 (new process): totals must carry over — 1000 tokens already spent.
  const p2 = new ScriptedProvider([{ ...LOOP, usage: heavy }]);
  const { agent: a2 } = makeAgent({
    provider: p2, workspace: ws,
    budget: { maxTotalTokens: 1500 }, maxTurns: 5
  });
  // Second run's first request adds another 1000 -> 2000 >= 1500 -> stop before 3rd request.
  const r2 = await a2.run(undefined, sessionId, true);
  assert.equal(r2.status, "budget_exceeded");
});

test("repeat counters accumulate across resume", async () => {
  const ws = await tempWorkspace();
  const sessionId = "repeat-persist";
  const p1 = new ScriptedProvider([LOOP]);
  const { agent: a1 } = makeAgent({ provider: p1, workspace: ws, loopRepeatLimit: 3, maxTurns: 2 });
  await a1.run("task", sessionId); // 2 identical calls -> count=2

  const p2 = new ScriptedProvider([LOOP]);
  const { agent: a2 } = makeAgent({ provider: p2, workspace: ws, loopRepeatLimit: 3, maxTurns: 5 });
  const r2 = await a2.run(undefined, sessionId, true);
  // count was 2; next identical call -> 3; following -> blocked => failed/loop
  assert.equal(r2.status, "failed");
  assert.match(r2.answer, /loop detected/i);
});

test("session lock release allows immediate reacquire", async () => {
  const { acquireSessionLock } = await import("../../src/runtime/session-lock.js");
  const ws = await tempWorkspace();
  const lock = acquireSessionLock(ws, "relock");
  lock.release();
  const lock2 = acquireSessionLock(ws, "relock");
  lock2.release();
});

test("final text answer completes and saves state", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  const provider = new ScriptedProvider([textResult("fin")]);
  const { agent } = makeAgent({ provider, workspace: ws, store });
  const r = await agent.run("task", "final-state");
  assert.equal(r.status, "completed");
  assert.equal(await store.getStatus("final-state"), "completed");
});

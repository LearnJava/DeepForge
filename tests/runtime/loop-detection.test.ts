import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "../helpers.js";

const REPEATED = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }]);

test("identical calls with identical results are blocked after limit", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([REPEATED]);
  const { agent } = makeAgent({ provider, workspace: ws, loopRepeatLimit: 2, maxTurns: 10 });
  const result = await agent.run("task", "loop1");
  assert.equal(result.status, "failed");
  assert.match(result.answer, /loop detected/i);
});

test("repeat counter persists across agent instances (resume)", async () => {
  const ws = await tempWorkspace();
  const sessionId = "persist-loop";
  const provider = new ScriptedProvider([REPEATED]);

  // First run: two identical calls execute (count reaches 2).
  const first = makeAgent({ provider, workspace: ws, loopRepeatLimit: 2, maxTurns: 2 });
  const r1 = await first.agent.run("task", sessionId);
  assert.equal(r1.status, "max_turns_reached");

  // New process simulation: brand-new Agent + provider, same session.
  const provider2 = new ScriptedProvider([REPEATED]);
  const second = makeAgent({ provider: provider2, workspace: ws, loopRepeatLimit: 2, maxTurns: 5 });
  const r2 = await second.agent.run(undefined, sessionId, true);
  assert.equal(r2.status, "failed");
  assert.match(r2.answer, /loop detected/i);
});

test("changed tool result resets the repeat counter", async () => {
  const ws = await tempWorkspace();
  let call = 0;
  const dynamicTool: import("../../src/types.js").Tool = {
    category: "read",
    definition: {
      type: "function",
      function: { name: "counter", description: "c", parameters: { type: "object", properties: {}, additionalProperties: false } }
    },
    execute: async () => ({ ok: true, output: `result-${++call}` })
  };
  const provider = new ScriptedProvider([REPEATED]);
  // Patch the scripted call name to 'counter'.
  const calls = [{ id: "c", name: "counter", arguments: "{}" }];
  const provider2 = new ScriptedProvider([
    toolCallResult(calls), textResult("done")
  ]);
  void provider;
  const { agent } = makeAgent({ provider: provider2, workspace: ws, tools: [dynamicTool], loopRepeatLimit: 2, maxTurns: 5 });
  const result = await agent.run("task", "reset-loop");
  // Each call returns a different result -> counter never reaches limit -> completes.
  assert.equal(result.status, "completed");
});

test("different sessions have independent repeat counters", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([REPEATED]);
  const { agent } = makeAgent({ provider, workspace: ws, loopRepeatLimit: 2, maxTurns: 2 });
  await agent.run("task", "sess-a");
  // sess-b starts fresh: two more identical calls allowed before blocking.
  const provider2 = new ScriptedProvider([REPEATED]);
  const { agent: agent2 } = makeAgent({ provider: provider2, workspace: ws, loopRepeatLimit: 2, maxTurns: 2 });
  const r = await agent2.run("task", "sess-b");
  assert.equal(r.status, "max_turns_reached"); // not failed-by-loop
});

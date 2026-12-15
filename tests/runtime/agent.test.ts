import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider, fakeTool } from "../helpers.js";
import type { Tool } from "../../src/types.js";

test("agent returns final text answer and marks completed", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([textResult("All done.")]);
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("do something", "s1");
  assert.equal(result.status, "completed");
  assert.match(result.answer, /All done/);
});

test("tool call round-trip: assistant calls tool, tool result is appended", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("used the tool")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("task", "s2");
  assert.equal(result.status, "completed");
  // Second request must contain the tool result message.
  const secondReq = provider.requests[1]!;
  const last = secondReq.messages[secondReq.messages.length - 1]!;
  assert.equal(last.role, "tool");
  assert.equal(last.tool_call_id, "c1");
  assert.match(last.content ?? "", /tool output/);
});

test("unknown tool produces error tool message, agent continues", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "nope", arguments: "{}" }]),
    textResult("recovered")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("task", "s3");
  assert.equal(result.status, "completed");
  const toolMsg = provider.requests[1]!.messages.at(-1)!;
  assert.match(toolMsg.content ?? "", /Unknown tool/);
});

test("invalid JSON arguments produce error tool message", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{bad json" }]),
    textResult("ok")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("task", "s4");
  assert.equal(result.status, "completed");
  assert.match(provider.requests[1]!.messages.at(-1)!.content ?? "", /Invalid JSON/);
});

test("schema validation rejects unexpected arguments", async () => {
  const ws = await tempWorkspace();
  const strictTool: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "strict",
        description: "strict",
        parameters: {
          type: "object",
          properties: { a: { type: "string" } },
          required: ["a"],
          additionalProperties: false
        }
      }
    },
    execute: async () => ({ ok: true, output: "never" })
  };
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "strict", arguments: "{\"b\":1}" }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, tools: [strictTool] });
  await agent.run("task", "s5");
  assert.match(provider.requests[1]!.messages.at(-1)!.content ?? "", /Argument validation failed/);
});

test("multiple tool calls in one turn each get a tool message", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "echo", arguments: "{}" },
      { id: "c2", name: "echo", arguments: "{}" }
    ]),
    textResult("both done")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("task", "s6");
  assert.equal(result.status, "completed");
  const msgs = provider.requests[1]!.messages;
  const toolMsgs = msgs.filter(m => m.role === "tool");
  assert.equal(toolMsgs.length, 2);
  assert.deepEqual(toolMsgs.map(m => m.tool_call_id), ["c1", "c2"]);
});

test("maxTurns stops the loop with max_turns_reached", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([toolCallResult([{ id: "c", name: "echo", arguments: "{}" }])]);
  const { agent } = makeAgent({ provider, workspace: ws, maxTurns: 3 });
  const result = await agent.run("task", "s7");
  assert.equal(result.status, "max_turns_reached");
});

test("provider failure yields failed status", async () => {
  const ws = await tempWorkspace();
  const provider: import("../../src/runtime/agent.js").ProviderLike = {
    complete: async () => { throw new Error("API down"); }
  };
  const { agent } = makeAgent({ provider, workspace: ws });
  const result = await agent.run("task", "s8");
  assert.equal(result.status, "failed");
  assert.match(result.answer, /API down/);
});

test("denied permission produces tool error and agent continues", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("ok")
  ]);
  const writeTool = fakeTool("echo", "x", "write");
  const { agent } = makeAgent({
    provider, workspace: ws, tools: [writeTool],
    policies: { write: "ask" },
    askUser: async () => "deny"
  });
  const result = await agent.run("task", "s9");
  assert.equal(result.status, "completed");
  assert.match(provider.requests[1]!.messages.at(-1)!.content ?? "", /Denied by user/);
});

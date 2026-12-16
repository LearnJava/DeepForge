import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider, fakeTool } from "./helpers.js";
import { compactHistory, estimateHistoryTokens } from "../src/context/compaction.js";
import { TaskStateUpdater } from "../src/task/updater.js";
import { TaskStore } from "../src/task/store.js";
import { emptyTaskState } from "../src/task/types.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { loadConfig } from "../src/config.js";
import type { ChatMessage } from "../src/types.js";

async function makeUpdater(ws: string, sessionId: string): Promise<TaskStateUpdater> {
  return new TaskStateUpdater(new TaskStore(ws), sessionId, emptyTaskState("goal"), []);
}

test("agent compacts history past threshold and emits context.compacted with dropped[]", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    toolCallResult([{ id: "c2", name: "echo", arguments: "{}" }]),
    textResult("done")
  ]);
  const bigEcho = fakeTool("echo", "x".repeat(600));
  const { agent } = makeAgent({
    provider, workspace: ws, tools: [bigEcho], traceEnabled: true, maxHistoryChars: 1600
  });
  const result = await agent.run("task", "compact-threshold");
  assert.equal(result.status, "completed");

  const { events } = await readTrace(new SessionStore(ws).sessionPath("compact-threshold", "trace.jsonl"));
  const compacted = events.find(e => e.type === "context.compacted");
  assert.ok(compacted, "expected context.compacted event");
  assert.equal(compacted!.payload.applied, true);
  assert.ok(Array.isArray(compacted!.payload.dropped) && (compacted!.payload.dropped as unknown[]).length > 0);
  assert.ok((compacted!.payload.messagesBefore as number) > (compacted!.payload.messagesAfter as number));

  const lastRequest = provider.requests[provider.requests.length - 1]!;
  assert.equal(lastRequest.messages[0]!.role, "system");
  assert.match(lastRequest.messages[0]!.content ?? "", /\[context compaction\]/);
  assert.ok(lastRequest.messages.every(m => m.role === "system" || m.role === "user"));
  assert.ok(!JSON.stringify(lastRequest.messages).includes("Key state: see session transcript on disk"));
});

test("compaction fails closed when an anchor would be missing", async () => {
  const ws = await tempWorkspace();
  const updater = await makeUpdater(ws, "compact-anchor");
  await updater.addDecision("keep-this-decision-anchor", "because reasons");
  const messages: ChatMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: "task" },
    { role: "assistant", content: "some history" }
  ];
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const result = await compactHistory(messages, {
    reason: "manual",
    updater,
    maxTokens: 20,
    trace: { append: async (type, payload = {}) => { events.push({ type, payload }); } }
  });
  assert.equal(result.applied, false);
  assert.deepEqual(result.messages, messages);
  assert.ok(result.missingAnchors.some(a => a.includes("keep-this-decision-anchor")));
  assert.equal(events.length, 1);
  assert.equal(events[0]!.type, "context.compacted");
  assert.equal(events[0]!.payload.applied, false);
  assert.match(String(events[0]!.payload.error), /anchor validation failed/);
});

test("compaction extracts decisions, hypotheses and inspected files from history", async () => {
  const ws = await tempWorkspace();
  const updater = await makeUpdater(ws, "compact-extract");
  const call = (id: string, name: string, args: unknown) => ({
    role: "assistant" as const,
    content: null,
    tool_calls: [{ id, name, arguments: JSON.stringify(args) }]
  });
  const messages: ChatMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: "fix bug" },
    call("c1", "update_task_state", { operation: "add_decision", text: "Use zod", reason: "already installed" }),
    { role: "tool", tool_call_id: "c1", content: "Task state updated (add_decision)." },
    call("c2", "update_task_state", { operation: "mark_hypothesis", claim: "parser bug is caching", status: "rejected", rejectionReason: "cache disabled" }),
    { role: "tool", tool_call_id: "c2", content: "Task state updated (mark_hypothesis)." },
    call("c3", "read_file", { path: "src/index.ts" }),
    { role: "tool", tool_call_id: "c3", content: "file body" },
    call("c4", "echo", {}),
    { role: "tool", tool_call_id: "c4", content: "ERROR: boom" }
  ];
  const before = estimateHistoryTokens(messages);
  assert.ok(before > 0);
  const result = await compactHistory(messages, { reason: "manual", updater, maxTokens: 1000 });
  assert.equal(result.applied, true);
  const state = updater.getState();
  assert.ok(state.decisions.some(d => d.text === "Use zod"));
  assert.ok(state.openHypotheses.some(h => h.claim === "parser bug is caching" && h.status === "rejected"));
  assert.ok(state.inspectedFiles.some(f => f.path === "src/index.ts"));
  assert.ok(state.failedAttempts.some(f => f.action === "echo"));
  const text = JSON.stringify(result.messages);
  assert.match(text, /Use zod/);
  assert.match(text, /parser bug is caching/);
});

test("resume triggers compaction even below the token threshold", async () => {
  const ws = await tempWorkspace();
  const first = new ScriptedProvider([textResult("first done")]);
  const firstAgent = makeAgent({ provider: first, workspace: ws, traceEnabled: true });
  await firstAgent.agent.run("remember this task", "compact-resume");

  const second = new ScriptedProvider([textResult("resumed done")]);
  const secondAgent = makeAgent({ provider: second, workspace: ws, traceEnabled: true });
  const result = await secondAgent.agent.run(undefined, "compact-resume", true);
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("compact-resume", "trace.jsonl"));
  const compacted = events.find(e => e.type === "context.compacted");
  assert.ok(compacted, "expected resume compaction event");
  assert.equal(compacted!.payload.reason, "resume");
  assert.equal(compacted!.payload.applied, true);
  const req = second.requests[0]!;
  assert.match(req.messages[0]!.content ?? "", /\[context compaction\]/);
});

test("config parses compaction threshold", async () => {
  const ws = await tempWorkspace();
  const prev = process.env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD;
  try {
    delete process.env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD;
    assert.equal(loadConfig(ws).context.compactionThreshold, 0.8);
    process.env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD = "0.5";
    assert.equal(loadConfig(ws).context.compactionThreshold, 0.5);
  } finally {
    if (prev === undefined) delete process.env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD;
    else process.env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD = prev;
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider, fakeTool } from "./helpers.js";
import { compactHistory, estimateHistoryTokens, reconcileTaskState } from "../src/context/compaction.js";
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

interface RecallSession {
  id: string;
  goal: string;
  fillerPairs: number;
  anchors: {
    decision: string;
    decisionReason: string;
    hypothesis: string;
    rejectionReason: string;
    testCommand: string;
    testSummary: string;
    changedFile: string;
    failedAction: string;
    failedApproach: string;
    failReason: string;
    lesson: string;
  };
}

function toolExchange(id: string, name: string, args: unknown, result: string): ChatMessage[] {
  return [
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id, name, arguments: JSON.stringify(args) }]
    },
    { role: "tool", tool_call_id: id, content: result }
  ];
}

function buildRecallMessages(session: RecallSession): ChatMessage[] {
  const messages: ChatMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: `Task: ${session.goal}` }
  ];
  for (let i = 0; i < session.fillerPairs; i++) {
    messages.push(
      { role: "assistant", content: `filler turn ${i}: inspecting ${session.id}` },
      { role: "user", content: `filler result ${i}: still working on ${session.id}` }
    );
  }
  const a = session.anchors;
  messages.push(...toolExchange("d1", "update_task_state", {
    operation: "add_decision", text: a.decision, reason: a.decisionReason
  }, "Task state updated (add_decision)."));
  messages.push(...toolExchange("h1", "update_task_state", {
    operation: "mark_hypothesis", claim: a.hypothesis, status: "rejected", rejectionReason: a.rejectionReason
  }, "Task state updated (mark_hypothesis)."));
  messages.push(...toolExchange("t1", "run_command", { command: a.testCommand }, a.testSummary));
  messages.push(...toolExchange("w1", "write_file", { path: a.changedFile, content: "// changed\n" }, `Wrote ${a.changedFile}`));
  messages.push(...toolExchange("f1", "update_task_state", {
    operation: "add_failed_attempt", action: a.failedAction, approach: a.failedApproach,
    reason: a.failReason, lesson: a.lesson
  }, "Task state updated (add_failed_attempt)."));
  return messages;
}

const recallSessions: RecallSession[] = JSON.parse(
  await fs.readFile(path.join(process.cwd(), "benchmarks", "compaction-recall", "sessions.json"), "utf8")
).sessions;

recallSessions.forEach((session, index) => {
  test(`anchor ${index + 1} survives compaction in state and context`, async () => {
    const ws = await tempWorkspace();
    const updater = await makeUpdater(ws, `recall-${index + 1}`);
    const messages = buildRecallMessages(session);
    const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
    const result = await compactHistory(messages, {
      reason: "manual",
      updater,
      maxTokens: 32_000,
      trace: { append: async (type, payload = {}) => { events.push({ type, payload }); } }
    });
    assert.equal(result.applied, true, `compaction failed: ${result.missingAnchors.join("; ")}`);

    const a = session.anchors;
    const state = updater.getState();
    assert.ok(state.decisions.some(d => d.text === a.decision), "decision missing from TaskState");
    assert.ok(state.openHypotheses.some(h =>
      h.claim === a.hypothesis && h.status === "rejected" && h.rejectionReason === a.rejectionReason
    ), "rejected hypothesis missing from TaskState");
    assert.ok(state.testResults.some(t =>
      t.command === a.testCommand && t.summary === a.testSummary
    ), "test result missing from TaskState");
    assert.ok(state.changedFiles.some(f => f.path === a.changedFile), "changed file missing from TaskState");
    assert.ok(state.failedAttempts.some(f =>
      f.action === a.failedAction && f.approach === a.failedApproach && f.lesson === a.lesson
    ), "failed-attempt lesson missing from TaskState");

    const contextText = result.messages.map(m => m.content ?? "").join("\n");
    for (const [label, value] of [
      ["decision", a.decision],
      ["rejected hypothesis", a.hypothesis],
      ["rejection reason", a.rejectionReason],
      ["test command", a.testCommand],
      ["test result", a.testSummary],
      ["changed file", a.changedFile],
      ["lesson", a.lesson]
    ] as const) {
      assert.ok(contextText.includes(value), `${label} missing from assembled context after compaction: ${value}`);
    }
    const compacted = events.find(e => e.type === "context.compacted");
    assert.ok(compacted, "context.compacted event missing");
    assert.equal(compacted!.payload.applied, true);
    assert.ok(Array.isArray(compacted!.payload.divergences));
  });
});

test("reconciliation logs divergence", async () => {
  const ws = await tempWorkspace();
  const updater = await makeUpdater(ws, "reconcile-divergence");
  await updater.addDecision("state-only-decision-xyz", "recorded earlier");
  await updater.addFailedAttempt("apply_patch", "whole file", "ERROR: mismatch", "state-only-lesson-xyz");

  const messages: ChatMessage[] = [
    { role: "system", content: "sys" },
    { role: "user", content: "continue" },
    ...toolExchange("w1", "write_file", { path: "src/unrecorded.ts", content: "x" }, "Wrote src/unrecorded.ts"),
    ...toolExchange("d1", "update_task_state", {
      operation: "add_decision", text: "message-only-decision-xyz", reason: "recent"
    }, "Task state updated (add_decision).")
  ];

  const direct = reconcileTaskState(updater.getState(), messages);
  assert.ok(direct.some(d =>
    d.kind === "state_only" && d.item === "decision" && d.detail.includes("state-only-decision-xyz")
  ), "expected state_only decision divergence");
  assert.ok(direct.some(d =>
    d.kind === "message_only" && d.item === "decision" && d.detail.includes("message-only-decision-xyz")
  ), "expected message_only decision divergence");
  assert.ok(direct.some(d =>
    d.kind === "message_only" && d.item === "changedFile" && d.detail.includes("src/unrecorded.ts")
  ), "expected message_only changedFile divergence");

  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const result = await compactHistory(messages, {
    reason: "manual",
    updater,
    maxTokens: 4000,
    trace: { append: async (type, payload = {}) => { events.push({ type, payload }); } }
  });
  const compacted = events.find(e => e.type === "context.compacted");
  assert.ok(compacted, "expected context.compacted event");
  const logged = compacted!.payload.divergences as Array<{ kind: string; item: string; detail: string }>;
  assert.ok(Array.isArray(logged));
  assert.ok(logged.some(d =>
    d.kind === "state_only" && d.item === "decision" && d.detail.includes("state-only-decision-xyz")
  ), "expected divergence to be logged in context.compacted");
  assert.ok(result.divergences.some(d =>
    d.kind === "state_only" && d.item === "failedAttempt" && d.detail.includes("state-only-lesson-xyz")
  ));
});

test("forced compaction hook works", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("done")
  ]);
  let forced = false;
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [fakeTool("echo", "ok")],
    traceEnabled: true,
    forceCompaction: () => {
      if (forced || provider.requests.length < 1) return false;
      forced = true;
      return true;
    }
  });
  const result = await agent.run("force compaction below threshold", "forced-compaction-hook");
  assert.equal(result.status, "completed");

  const events = (await readTrace(new SessionStore(ws).sessionPath("forced-compaction-hook", "trace.jsonl"))).events;
  const compacted = events.find(e => e.type === "context.compacted");
  assert.ok(compacted, "expected forced context.compacted event");
  assert.equal(compacted!.payload.reason, "manual");
  assert.equal(compacted!.payload.applied, true);
  const lastRequest = provider.requests[provider.requests.length - 1]!;
  assert.match(lastRequest.messages[0]!.content ?? "", /\[context compaction\]/);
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

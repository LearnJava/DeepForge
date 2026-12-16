import { test } from "node:test";
import assert from "node:assert/strict";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "./helpers.js";
import { SessionStore, emptyRuntimeState } from "../src/storage/session-store.js";
import { TaskStore } from "../src/task/store.js";
import { TaskStateUpdater } from "../src/task/updater.js";
import { readTrace } from "../src/observability/trace.js";
import { createDefaultTools } from "../src/tools/index.js";

function sha1(content: string): string {
  return createHash("sha1").update(content).digest("hex");
}

async function writeFile(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content, "utf8");
}

test("kill at 50% then resume no re-research", async () => {
  const ws = await tempWorkspace();
  await writeFile(ws, "src/a.ts", "export const a = 1;\n");

  const first = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }])
  ]);
  const firstAgent = makeAgent({
    provider: first, workspace: ws, traceEnabled: true, maxTurns: 1, tools: createDefaultTools()
  });
  const firstResult = await firstAgent.agent.run("inspect src/a.ts", "kill-half");
  assert.equal(firstResult.status, "max_turns_reached");

  const second = new ScriptedProvider([textResult("done")]);
  const secondAgent = makeAgent({
    provider: second, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await secondAgent.agent.run(undefined, "kill-half", true);
  assert.equal(result.status, "completed");

  const resumedRequest = second.requests[0]!;
  assert.equal(resumedRequest.messages[0]!.role, "system");
  assert.match(resumedRequest.messages[0]!.content ?? "", /inspect src\/a\.ts/);
  assert.equal(resumedRequest.messages[1]!.role, "user");
  assert.match(resumedRequest.messages[1]!.content ?? "", /src\/a\.ts/);
  assert.match(resumedRequest.messages[1]!.content ?? "", /## Files/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("kill-half", "trace.jsonl"));
  assert.equal(events.filter(e => e.type === "tool.called" && e.payload.name === "read_file").length, 1);
});

test("persists mutatingToolUsed", async () => {
  const ws = await tempWorkspace();
  const first = new ScriptedProvider([
    toolCallResult([{
      id: "w1", name: "write_file",
      arguments: JSON.stringify({ path: "src/out.txt", content: "hello\n" })
    }])
  ]);
  const firstAgent = makeAgent({
    provider: first, workspace: ws, traceEnabled: true, maxTurns: 1, tools: createDefaultTools()
  });
  const firstResult = await firstAgent.agent.run("write out.txt", "mutating-state");
  assert.equal(firstResult.status, "max_turns_reached");

  const stored = await new SessionStore(ws).loadRuntimeState("mutating-state");
  assert.equal(stored.status, "ok");
  assert.equal(stored.state.mutatingToolUsed, true);
  const intent = stored.state.pendingIntents.find(i => i.callId === "w1");
  assert.ok(intent, "expected persisted intent");
  assert.equal(intent!.toolName, "write_file");
  assert.equal(intent!.status, "finished");
  assert.match(intent!.argsHash, /^[a-f0-9]+$/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("mutating-state", "trace.jsonl"));
  const intentEvent = events.find(e => e.type === "tool.intent" && e.payload.callId === "w1");
  const calledEvent = events.find(e => e.type === "tool.called" && e.payload.callId === "w1");
  assert.ok(intentEvent, "expected tool.intent event");
  assert.ok(calledEvent, "expected tool.called event");
  assert.ok(events.indexOf(intentEvent!) < events.indexOf(calledEvent!), "tool.intent must precede execution");
  assert.equal(intentEvent!.payload.toolName, "write_file");
  assert.equal(intentEvent!.payload.status, "started");

  // Old state files without the field default to false.
  const legacyFile = new SessionStore(ws).sessionPath("legacy-state", "state.json");
  await fs.mkdir(path.dirname(legacyFile), { recursive: true });
  const legacy = emptyRuntimeState() as unknown as Record<string, unknown>;
  delete legacy.mutatingToolUsed;
  delete legacy.pendingIntents;
  await fs.writeFile(legacyFile, JSON.stringify(legacy), "utf8");
  const legacyLoaded = await new SessionStore(ws).loadRuntimeState("legacy-state");
  assert.equal(legacyLoaded.status, "ok");
  assert.equal(legacyLoaded.state.mutatingToolUsed, false);
  assert.deepEqual(legacyLoaded.state.pendingIntents, []);
});

test("does not auto-retry unconfirmed side effect", async () => {
  const ws = await tempWorkspace();
  const sessionId = "crash-intent";
  const store = new SessionStore(ws);
  await store.saveMessage(sessionId, { role: "user", content: "Workspace: x\nTask: write file" });
  await store.saveMessage(sessionId, {
    role: "assistant",
    content: null,
    tool_calls: [{
      id: "side-1", name: "write_file",
      arguments: JSON.stringify({ path: "src/never.txt", content: "should not exist" })
    }]
  });
  const runtime = emptyRuntimeState();
  runtime.mutatingToolUsed = true;
  runtime.pendingIntents.push({
    callId: "side-1", toolName: "write_file", argsHash: "abc123", startedAt: 1000, status: "started"
  });
  await store.saveRuntimeState(sessionId, runtime);

  const provider = new ScriptedProvider([textResult("done")]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run(undefined, sessionId, true);
  assert.equal(result.status, "completed");
  await assert.rejects(fs.readFile(path.join(ws, "src/never.txt")), { code: "ENOENT" });

  const firstRequest = provider.requests[0]!;
  assert.equal(firstRequest.messages[0]!.role, "system");
  assert.equal(firstRequest.messages[1]!.role, "user");
  assert.match(firstRequest.messages[1]!.content ?? "", /## History/);
  const warning = firstRequest.messages.find(m =>
    m.role === "user" && /Unconfirmed side effects/.test(m.content ?? ""));
  assert.ok(warning, "expected unconfirmed side effects user message");
  assert.match(warning!.content ?? "", /write_file/);
  assert.match(warning!.content ?? "", /side-1/);

  const after = await store.loadRuntimeState(sessionId);
  const marked = after.state.pendingIntents.find(i => i.callId === "side-1");
  assert.ok(marked);
  assert.equal(marked!.status, "started");
  assert.equal(marked!.unconfirmed, true);
});

test("logs resume mismatch", async () => {
  const ws = await tempWorkspace();
  const sessionId = "resume-mismatch";
  const taskStore = new TaskStore(ws);
  const updater = await TaskStateUpdater.load(taskStore, sessionId, "ship parser");
  await updater.updatePlan([
    { id: "p1", description: "implement parser", status: "in_progress", evidenceIds: [] }
  ]);
  await updater.setNextAction("write unrelated documentation");

  const provider = new ScriptedProvider([textResult("done")]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run(undefined, sessionId, true);
  assert.equal(result.status, "completed");

  const { events } = await readTrace(new SessionStore(ws).sessionPath(sessionId, "trace.jsonl"));
  const mismatch = events.find(e => e.type === "resume.mismatch");
  assert.ok(mismatch, "expected resume.mismatch trace event");
  assert.equal(mismatch!.payload.nextAction, "write unrelated documentation");
  assert.equal(mismatch!.payload.planStep, "implement parser");
});

test("ruled-out not re-read without reason", async () => {
  const ws = await tempWorkspace();
  const sessionId = "ruled-out";
  await writeFile(ws, "src/dead.ts", "export const dead = 1;\n");
  const hash = sha1("export const dead = 1;\n");
  const taskStore = new TaskStore(ws);
  const updater = await TaskStateUpdater.load(taskStore, sessionId, "find the bug");
  await updater.updateInspectedFile({
    path: "src/dead.ts",
    reason: "inspect",
    finding: "unrelated helper",
    relevance: "ruled-out",
    hash,
    lastReadAt: 1
  });

  const provider = new ScriptedProvider([
    toolCallResult([{ id: "r1", name: "read_file", arguments: JSON.stringify({ path: "src/dead.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run(undefined, sessionId, true);
  assert.equal(result.status, "completed");

  const firstRequest = provider.requests[0]!;
  assert.match(firstRequest.messages[1]!.content ?? "", /src\/dead\.ts/);
  assert.match(firstRequest.messages[1]!.content ?? "", /ruled-out/);

  const toolMessage = provider.requests[1]!.messages.find(m => m.role === "tool" && m.tool_call_id === "r1");
  assert.ok(toolMessage);
  assert.match(toolMessage!.content ?? "", /Not re-read/);
  assert.match(toolMessage!.content ?? "", /ruled-out/);
  assert.ok(!(toolMessage!.content ?? "").includes("export const dead = 1;"));
});

test("ruled-out file is re-read when its content changed", async () => {
  const ws = await tempWorkspace();
  const sessionId = "ruled-out-changed";
  await writeFile(ws, "src/dead.ts", "v1\n");
  const taskStore = new TaskStore(ws);
  const updater = await TaskStateUpdater.load(taskStore, sessionId, "find the bug");
  await updater.updateInspectedFile({
    path: "src/dead.ts",
    reason: "inspect",
    finding: "old content",
    relevance: "ruled-out",
    hash: sha1("v1\n"),
    lastReadAt: 1
  });

  const stored = await new SessionStore(ws).loadRuntimeState(sessionId);
  assert.equal(stored.status, "missing");
  await writeFile(ws, "src/dead.ts", "v2\n");

  const provider = new ScriptedProvider([
    toolCallResult([{ id: "r2", name: "read_file", arguments: JSON.stringify({ path: "src/dead.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run(undefined, sessionId, true);
  assert.equal(result.status, "completed");
  const toolMessage = provider.requests[1]!.messages.find(m => m.role === "tool" && m.tool_call_id === "r2");
  assert.ok(toolMessage);
  assert.match(toolMessage!.content ?? "", /v2/);
});

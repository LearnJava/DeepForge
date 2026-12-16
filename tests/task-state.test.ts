import { test } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { pathToFileURL } from "node:url";
import { TaskStore, makeEvidenceId, createEvidence } from "../src/task/store.js";
import { TaskStateUpdater } from "../src/task/updater.js";
import { createDefaultTools } from "../src/tools/index.js";
import { createTaskStateTools } from "../src/tools/task-state-tools.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "./helpers.js";

async function updaterFor(ws: string, sessionId: string, goal = ""): Promise<{ store: TaskStore; updater: TaskStateUpdater }> {
  const store = new TaskStore(ws);
  return { store, updater: await TaskStateUpdater.load(store, sessionId, goal) };
}

test("round-trips without loss", async () => {
  const ws = await tempWorkspace();
  const { store, updater } = await updaterFor(ws, "roundtrip", "initial goal");
  const ev = await updater.addEvidence({ type: "file", ref: "src/a.ts", summary: "read file", at: 100 });
  await updater.setGoal("ship 3.3");
  await updater.addCriterion({ id: "c1", statement: "tests pass", status: "proven", evidenceIds: [ev.id] });
  await updater.addConstraint("no new deps");
  await updater.addDecision("use flat files", "matches session layout");
  await updater.addVerifiedFact("a.ts exists", ev.id);
  await updater.markHypothesis("cache needs invalidation", "rejected", "cache is session-only", "write test");
  await updater.updateInspectedFile({
    path: "src/a.ts", reason: "inspect", finding: "has store", relevance: "ruled-out", hash: "abc", lastReadAt: 123
  });
  await updater.addChangedFile("src/a.ts", "apply_patch");
  await updater.addTestResult("npm test", "pass", "all green", 456);
  await updater.addFailedAttempt("try X", "patch Y", "still failed", "check schema first");
  await updater.addOpenQuestion("is evidence sorted?");
  await updater.setNextAction("write tests");
  await updater.updatePlan([{ id: "p1", description: "implement store", status: "completed", evidenceIds: [ev.id] }]);

  const stateCheck = await store.loadTaskState("roundtrip");
  const evidenceCheck = await store.loadEvidence("roundtrip");
  assert.equal(stateCheck.status, "ok");
  assert.equal(evidenceCheck.status, "ok");
  assert.deepEqual(stateCheck.state, updater.getState());
  assert.deepEqual(evidenceCheck.evidence, updater.getEvidence());
  assert.equal(stateCheck.state.schemaVersion, 1);
  assert.equal(stateCheck.state.acceptanceCriteria[0]!.evidenceIds[0], ev.id);
  assert.equal(stateCheck.state.plan[0]!.evidenceIds[0], ev.id);
});

test("survives kill and reload identically", async () => {
  const ws = await tempWorkspace();
  const sessionId = "killed-session";
  const storeModule = pathToFileURL(path.resolve("src/task/store.ts")).href;
  const updaterModule = pathToFileURL(path.resolve("src/task/updater.ts")).href;
  const script = `
    import { TaskStore } from ${JSON.stringify(storeModule)};
    import { TaskStateUpdater } from ${JSON.stringify(updaterModule)};
    const store = new TaskStore(${JSON.stringify(ws)});
    const u = await TaskStateUpdater.load(store, ${JSON.stringify(sessionId)}, "survive kill");
    const ev = await u.addEvidence({ type: "command", ref: "echo hi", summary: "ok", at: 42 });
    await u.addDecision("durable decision", "stored atomically");
    await u.addVerifiedFact("fact survives", ev.id);
    await u.updateInspectedFile({ path: "x.ts", reason: "r", finding: "f", relevance: "ruled-out", hash: "h", lastReadAt: 7 });
    await u.updatePlan([{ id: "p1", description: "d", status: "in_progress", evidenceIds: [ev.id] }]);
    process.stdout.write("READY\\n");
    setInterval(() => {}, 1000);
  `;
  const child = spawn(process.execPath, ["--import", "tsx", "--input-type=module", "-e", script], {
    cwd: path.resolve("."), stdio: ["ignore", "pipe", "pipe"], windowsHide: true
  });
  await new Promise<void>((resolve, reject) => {
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("child did not become ready")); }, 15_000);
    let out = "";
    let err = "";
    child.stdout.on("data", (chunk: Buffer) => {
      out += chunk.toString("utf8");
      if (out.includes("READY")) { clearTimeout(timer); resolve(); }
    });
    child.stderr.on("data", (chunk: Buffer) => { err += chunk.toString("utf8"); });
    child.once("exit", code => {
      if (!out.includes("READY")) { clearTimeout(timer); reject(new Error(`child exited ${code}: ${err}`)); }
    });
  });
  child.kill("SIGKILL");
  await new Promise<void>(resolve => child.once("exit", () => resolve()));

  const fresh = new TaskStore(ws);
  const state = await fresh.loadTaskState(sessionId);
  const evidence = await fresh.loadEvidence(sessionId);
  assert.equal(state.status, "ok");
  assert.equal(evidence.status, "ok");
  const reloaded = await TaskStateUpdater.load(fresh, sessionId, "different goal");
  assert.deepEqual(reloaded.getState(), state.state);
  assert.equal(state.state.goal, "survive kill");
  assert.equal(state.state.decisions[0]!.text, "durable decision");
  assert.equal(state.state.verifiedFacts[0]!.evidenceId, evidence.evidence[0]!.id);
  assert.equal(state.state.inspectedFiles[0]!.relevance, "ruled-out");
  assert.equal(state.state.plan[0]!.status, "in_progress");
  assert.equal(evidence.evidence[0]!.id, makeEvidenceId("command", "echo hi", "ok", 42));
});

test("atomic write", async () => {
  const ws = await tempWorkspace();
  const { store, updater } = await updaterFor(ws, "atomic");
  const created = createEvidence({ type: "tool", ref: "read_file", summary: "ok", at: 1 });
  assert.equal(created.id, "ev_" + createHash("sha1").update("tool:read_file:ok:1").digest("hex").slice(0, 16));
  await updater.addDecision("first", "reason");
  const stateFile = store.taskStatePath("atomic");
  const tmpFile = `${stateFile}.tmp`;
  const raw = await fs.readFile(stateFile, "utf8");
  assert.equal(JSON.parse(raw).decisions.length, 1);
  await assert.rejects(fs.readFile(tmpFile), { code: "ENOENT" });

  // A stale/garbage tmp file never affects the committed state.
  await fs.writeFile(tmpFile, "{broken", "utf8");
  const loaded = await store.loadTaskState("atomic");
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.decisions[0]!.text, "first");

  await updater.addDecision("second", "reason");
  await assert.rejects(fs.readFile(tmpFile), { code: "ENOENT" });
  const after = JSON.parse(await fs.readFile(stateFile, "utf8"));
  assert.equal(after.decisions.length, 2);
});

test("evidence refs not broken", async () => {
  const ws = await tempWorkspace();
  const { store, updater } = await updaterFor(ws, "refs", "goal");
  const ev = await updater.addEvidence({ type: "test", ref: "npm test", summary: "pass", at: 10 });
  await updater.addCriterion({ id: "c1", statement: "tests", status: "proven", evidenceIds: [ev.id] });
  await updater.updatePlan([{ id: "p1", description: "run tests", status: "completed", evidenceIds: [ev.id] }]);
  await updater.addVerifiedFact("suite green", ev.id);
  await updater.addTestResult("npm test", "pass", "green", 11, ev.id);

  const ids = new Set(updater.getEvidence().map(e => e.id));
  const state = updater.getState();
  for (const criterion of state.acceptanceCriteria) {
    for (const id of criterion.evidenceIds) assert.ok(ids.has(id), `criterion ref ${id}`);
  }
  for (const step of state.plan) {
    for (const id of step.evidenceIds) assert.ok(ids.has(id), `plan ref ${id}`);
  }
  for (const fact of state.verifiedFacts) assert.ok(ids.has(fact.evidenceId), `fact ref ${fact.evidenceId}`);
  for (const result of state.testResults) assert.ok(ids.has(result.evidenceId), `test ref ${result.evidenceId}`);

  const before = JSON.stringify(state);
  await assert.rejects(updater.addVerifiedFact("bad", "ev_missing"));
  await assert.rejects(updater.addCriterion({ id: "c2", statement: "bad", status: "proven", evidenceIds: ["ev_missing"] }));
  await assert.rejects(updater.updatePlan([{ id: "p2", description: "bad", status: "completed", evidenceIds: ["ev_missing"] }]));
  await assert.rejects(updater.addTestResult("x", "pass", "y", 1, "ev_missing"));
  assert.equal(JSON.stringify(updater.getState()), before);

  const reloaded = await store.loadTaskState("refs");
  assert.equal(reloaded.status, "ok");
  assert.equal(reloaded.state.verifiedFacts.length, 1);
  assert.ok(ids.has(reloaded.state.acceptanceCriteria[0]!.evidenceIds[0]!));
});

test("runtime auto-fills inspectedFiles", async () => {
  const ws = await tempWorkspace();
  await fs.mkdir(path.join(ws, "src"), { recursive: true });
  const content = "export const answer = 42;\n";
  await fs.writeFile(path.join(ws, "src", "hello.ts"), content, "utf8");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/hello.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, tools: createDefaultTools(), traceEnabled: true
  });
  const result = await agent.run("inspect hello", "auto-inspect");
  assert.equal(result.status, "completed");

  const store = new TaskStore(ws);
  const loaded = await store.loadTaskState("auto-inspect");
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.goal, "inspect hello");
  const inspected = loaded.state.inspectedFiles.find(f => f.path === "src/hello.ts");
  assert.ok(inspected, "expected inspectedFiles entry");
  const expectedHash = createHash("sha1").update(content).digest("hex");
  assert.equal(inspected!.hash, expectedHash);
  assert.equal(typeof inspected!.lastReadAt, "number");

  const { events } = await readTrace(new SessionStore(ws).sessionPath("auto-inspect", "trace.jsonl"));
  assert.ok(events.some(e => e.type === "taskstate.updated" && e.payload.operation === "update_inspected_file"));
});

test("runtime auto-fills changedFiles and testResults with evidence", async () => {
  const ws = await tempWorkspace();
  await fs.writeFile(path.join(ws, "target.txt"), "old\n", "utf8");
  const fakeRunCommand = {
    category: "execute" as const,
    definition: {
      type: "function" as const,
      function: {
        name: "run_command",
        description: "fake command",
        parameters: {
          type: "object",
          properties: { command: { type: "string" } },
          required: ["command"],
          additionalProperties: false
        }
      }
    },
    async execute() { return { ok: true, output: "exit=0\nall tests passed" }; }
  };
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "write_file", arguments: JSON.stringify({ path: "target.txt", content: "new\n" }) },
      { id: "c2", name: "apply_patch", arguments: JSON.stringify({ edits: [{ path: "target.txt", old_text: "new", new_text: "updated" }] }) },
      { id: "c3", name: "run_command", arguments: JSON.stringify({ command: "npm test" }) }
    ]),
    textResult("done")
  ]);
  const tools = [...createDefaultTools().filter(t => t.definition.function.name !== "run_command"), fakeRunCommand];
  const { agent } = makeAgent({ provider, workspace: ws, tools, traceEnabled: true });
  const result = await agent.run("change and test", "auto-change");
  assert.equal(result.status, "completed");

  const store = new TaskStore(ws);
  const loaded = await store.loadTaskState("auto-change");
  const evidence = await store.loadEvidence("auto-change");
  assert.equal(loaded.status, "ok");
  assert.equal(evidence.status, "ok");
  assert.equal(loaded.state.changedFiles.find(f => f.path === "target.txt")?.reason, "apply_patch");
  assert.equal(loaded.state.testResults.length, 1);
  const tr = loaded.state.testResults[0]!;
  assert.equal(tr.command, "npm test");
  assert.equal(tr.result, "pass");
  assert.ok(evidence.evidence.some(e => e.id === tr.evidenceId && e.type === "test"));
  const { events } = await readTrace(new SessionStore(ws).sessionPath("auto-change", "trace.jsonl"));
  assert.ok(events.some(e => e.type === "evidence.added"));
});

test("rejects invalid model update", async () => {
  const ws = await tempWorkspace();
  const tool = createTaskStateTools()[0]!;
  const context = {
    workspace: ws,
    sessionId: "invalid-tool",
    maxOutputChars: 10_000,
    approve: async () => "deny" as const
  };
  const missingReason = await tool.execute({ operation: "add_decision", text: "x" }, context);
  assert.equal(missingReason.ok, false);
  assert.match(missingReason.error ?? "", /Invalid task state update/);
  const unknownOp = await tool.execute({ operation: "delete_evidence" }, context);
  assert.equal(unknownOp.ok, false);
  const mechanical = await tool.execute({ operation: "update_inspected_file", path: "x" }, context);
  assert.equal(mechanical.ok, false);
  const extra = await tool.execute({ operation: "set_goal", goal: "g", extra: true }, context);
  assert.equal(extra.ok, false);

  // Through the agent loop: invalid call is answered as ERROR and state stays empty.
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "update_task_state", arguments: JSON.stringify({ operation: "add_decision", text: "no reason" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, tools: createDefaultTools() });
  const result = await agent.run("task", "invalid-via-agent");
  assert.equal(result.status, "completed");
  const toolMsg = provider.requests[1]!.messages.find(m => m.role === "tool");
  assert.match(toolMsg?.content ?? "", /^ERROR: .*Invalid task state update/);
  const loaded = await new TaskStore(ws).loadTaskState("invalid-via-agent");
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.decisions.length, 0);
});

test("update_task_state is registered and reachable from Agent.run", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "update_task_state", arguments: JSON.stringify({ operation: "add_decision", text: "use zod", reason: "already a dependency" }) },
      { id: "c2", name: "update_task_state", arguments: JSON.stringify({ operation: "update_plan", plan: [{ id: "p1", description: "implement", status: "in_progress", evidenceIds: [] }] }) },
      { id: "c3", name: "update_task_state", arguments: JSON.stringify({ operation: "set_next_action", nextAction: "run tests" }) }
    ]),
    textResult("done")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, tools: createDefaultTools(), traceEnabled: true });
  const result = await agent.run("plan work", "reachable");
  assert.equal(result.status, "completed");
  assert.ok(provider.requests[0]!.tools?.some(t => t.function.name === "update_task_state"));

  const loaded = await new TaskStore(ws).loadTaskState("reachable");
  assert.equal(loaded.status, "ok");
  assert.equal(loaded.state.decisions[0]!.text, "use zod");
  assert.equal(loaded.state.plan[0]!.status, "in_progress");
  assert.equal(loaded.state.nextAction, "run tests");

  const { events } = await readTrace(new SessionStore(ws).sessionPath("reachable", "trace.jsonl"));
  assert.ok(events.some(e => e.type === "taskstate.updated" && e.payload.operation === "add_decision"));
  assert.ok(events.some(e => e.type === "taskstate.updated" && e.payload.operation === "update_plan"));
  assert.ok(events.some(e => e.type === "plan.updated"));
});

test("corrupt state fails safe", async () => {
  const ws = await tempWorkspace();
  const store = new TaskStore(ws);
  const sessionId = "corrupt-task";
  await fs.mkdir(path.dirname(store.taskStatePath(sessionId)), { recursive: true });
  await fs.writeFile(store.taskStatePath(sessionId), "{not valid json", "utf8");

  const provider = new ScriptedProvider([textResult("should not be called")]);
  const { agent } = makeAgent({ provider, workspace: ws, tools: createDefaultTools() });
  const result = await agent.run("task", sessionId);
  assert.equal(result.status, "failed");
  assert.match(result.answer, /corrupt/i);
  assert.equal(provider.requests.length, 0);
  assert.equal(await fs.readFile(store.taskStatePath(sessionId), "utf8"), "{not valid json");

  // Evidence corruption also refuses to continue.
  const sessionId2 = "corrupt-evidence";
  await fs.mkdir(path.dirname(store.evidencePath(sessionId2)), { recursive: true });
  await fs.writeFile(store.evidencePath(sessionId2), "[]broken", "utf8");
  const provider2 = new ScriptedProvider([textResult("nope")]);
  const run2 = makeAgent({ provider: provider2, workspace: ws, tools: createDefaultTools() });
  const result2 = await run2.agent.run("task", sessionId2);
  assert.equal(result2.status, "failed");
  assert.equal(provider2.requests.length, 0);
});

test("never deletes evidence on any operation", async () => {
  const ws = await tempWorkspace();
  const { store, updater } = await updaterFor(ws, "no-delete", "goal");
  assert.equal(typeof (updater as unknown as Record<string, unknown>).compact, "undefined");
  const ev1 = await updater.addEvidence({ type: "file", ref: "a.ts", summary: "inspected", at: 1 });
  const ev2 = await updater.addEvidence({ type: "diff", ref: "a.ts", summary: "changed", at: 2 });
  await updater.addVerifiedFact("fact one", ev1.id);
  await updater.updateInspectedFile({ path: "a.ts", reason: "first", finding: "old", relevance: "ruled-out", hash: "h1", lastReadAt: 1 });
  await updater.markHypothesis("rejected hypo", "rejected", "test contradicted it", "test");

  await updater.setGoal("new goal");
  await updater.addCriterion({ id: "c1", statement: "criterion", status: "proven", evidenceIds: [ev1.id, ev2.id] });
  await updater.addConstraint("constraint");
  await updater.addDecision("decision", "reason");
  await updater.addVerifiedFact("fact two", ev2.id);
  await updater.markHypothesis("confirmed hypo", "confirmed");
  // Same ruled-out file updated without relevance must stay present and ruled-out.
  await updater.updateInspectedFile({ path: "a.ts", finding: "new finding", lastReadAt: 2 });
  await updater.addChangedFile("a.ts", "apply_patch");
  await updater.setNextAction("next");
  await updater.updatePlan([{ id: "p1", description: "step", status: "completed", evidenceIds: [ev2.id] }]);
  await updater.addFailedAttempt("action", "approach", "reason", "lesson");
  await updater.addOpenQuestion("question");
  const testEv = await updater.addEvidence({ type: "test", ref: "npm test", summary: "pass", at: 3 });
  await updater.addTestResult("npm test", "pass", "pass", 3, testEv.id);

  const state = updater.getState();
  const evidence = updater.getEvidence();
  assert.ok(evidence.some(e => e.id === ev1.id));
  assert.ok(evidence.some(e => e.id === ev2.id));
  assert.ok(evidence.some(e => e.id === testEv.id));
  assert.ok(state.verifiedFacts.some(f => f.claim === "fact one" && f.evidenceId === ev1.id));
  assert.ok(state.verifiedFacts.some(f => f.claim === "fact two" && f.evidenceId === ev2.id));
  const ruledOut = state.inspectedFiles.find(f => f.path === "a.ts");
  assert.ok(ruledOut);
  assert.equal(ruledOut!.relevance, "ruled-out");
  assert.equal(ruledOut!.finding, "new finding");
  const rejected = state.openHypotheses.find(h => h.claim === "rejected hypo");
  assert.ok(rejected);
  assert.equal(rejected!.status, "rejected");
  assert.equal(rejected!.rejectionReason, "test contradicted it");

  const storedEvidence = await store.loadEvidence("no-delete");
  assert.equal(storedEvidence.status, "ok");
  assert.deepEqual(storedEvidence.evidence.map(e => e.id), evidence.map(e => e.id));
});

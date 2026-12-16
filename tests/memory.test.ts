import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import { ErrorMemory, errorSignature } from "../src/memory/error.js";
import {
  DEFAULT_DECAY_PERIOD_MS,
  loadMemoryFile,
  memoryFilePath,
  ProjectMemory,
  recordVerifiedFactsInMemory,
  emptyMemoryFile
} from "../src/memory/project.js";
import { createEvidence } from "../src/task/store.js";
import { emptyTaskState } from "../src/task/types.js";
import { TaskStore } from "../src/task/store.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import type { Tool } from "../src/types.js";
import { loadConfig } from "../src/config.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

test("stores only verified facts", async () => {
  const ws = await tempWorkspace();
  const now = 1_000_000;
  const evidence = createEvidence({ type: "file", ref: "src/a.ts", summary: "read", at: now });
  const state = emptyTaskState("goal");
  state.verifiedFacts.push({ claim: "a.ts exports x", evidenceId: evidence.id, at: now });
  state.openHypotheses.push({ claim: "x is unused", test: "search", status: "confirmed" });

  const memory = new ProjectMemory(ws);
  const recorded = await memory.rememberVerifiedFacts(state, [evidence], now);
  assert.equal(recorded.length, 1);
  const facts = await memory.list(now);
  assert.equal(facts.length, 1);
  assert.equal(facts[0]!.claim, "a.ts exports x");
  assert.equal(facts[0]!.evidenceId, evidence.id);
  assert.ok(!facts.some(fact => fact.claim.includes("unused")));

  const raw = await fs.readFile(memoryFilePath(ws), "utf8");
  assert.match(raw, /a\.ts exports x/);
  const repeated = await memory.rememberVerifiedFacts(state, [evidence], now);
  assert.equal(repeated.length, 0);
  assert.equal((await memory.list(now)).length, 1);
});

test("rejects hypothesis without evidence", async () => {
  const ws = await tempWorkspace();
  const now = 2_000_000;
  const state = emptyTaskState("goal");
  state.openHypotheses.push({ claim: "guessed cause", test: "", status: "confirmed" });
  state.verifiedFacts.push({ claim: "dangling evidence", evidenceId: "ev_missing", at: now });
  state.verifiedFacts.push({ claim: "empty evidence", evidenceId: "", at: now });

  const memory = new ProjectMemory(ws);
  const recorded = await memory.rememberVerifiedFacts(state, [], now);
  assert.equal(recorded.length, 0);
  assert.equal((await memory.list(now)).length, 0);

  const data = emptyMemoryFile();
  const direct = recordVerifiedFactsInMemory(data, state, [], now);
  assert.equal(direct.length, 0);
  assert.equal(data.facts.length, 0);
});

test("decay reduces confidence", async () => {
  const ws = await tempWorkspace();
  const now = 3_000_000;
  const evidence = createEvidence({ type: "tool", ref: "run", summary: "ok", at: now });
  const state = emptyTaskState("goal");
  state.verifiedFacts.push({ claim: "npm test passes", evidenceId: evidence.id, at: now });

  const memory = new ProjectMemory(ws);
  await memory.rememberVerifiedFacts(state, [evidence], now);
  assert.equal((await memory.list(now))[0]!.confidence, 1);

  const afterOne = await memory.list(now + DEFAULT_DECAY_PERIOD_MS);
  assert.ok(afterOne[0]!.confidence < 1);
  assert.ok(Math.abs(afterOne[0]!.confidence - 0.95) < 1e-9);

  const afterTwo = await memory.list(now + 2 * DEFAULT_DECAY_PERIOD_MS);
  assert.ok(Math.abs(afterTwo[0]!.confidence - 0.9025) < 1e-9);
});

test("error lookup prevents repeat", async () => {
  const ws = await tempWorkspace();
  const now = 4_000_000;
  const memory = new ErrorMemory(ws);
  await memory.remember("Error: ENOENT: no such file 'src/a.ts'", "create src/a.ts first", now);
  const found = await memory.lookup("Error: ENOENT: no such file 'src/b.ts'", now);
  assert.equal(found?.fix, "create src/a.ts first");
  assert.equal(errorSignature("Error: ENOENT: no such file 'src/a.ts'"), errorSignature("Error: ENOENT: no such file 'src/b.ts'"));
  assert.equal(await memory.lookup("SyntaxError: unexpected token", now), undefined);

  await memory.remember("boom", "use the documented fix");
  const exploding: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: { name: "explode", description: "fails", parameters: { type: "object", properties: {}, additionalProperties: false } }
    },
    execute: async () => ({ ok: false, output: "", error: "boom" })
  };
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "e1", name: "explode", arguments: "{}" }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [exploding],
    traceEnabled: true,
    memory: { enabled: true }
  });
  const result = await agent.run("trigger error", "error-repeat");
  assert.equal(result.status, "completed");
  const toolMessage = provider.requests[1]!.messages.find(m => m.role === "tool" && m.tool_call_id === "e1");
  assert.match(toolMessage!.content ?? "", /Known fix for this error/);
  assert.match(toolMessage!.content ?? "", /use the documented fix/);
  const { events } = await readTrace(new SessionStore(ws).sessionPath("error-repeat", "trace.jsonl"));
  assert.ok(events.some(event => event.type === "memory.retrieval" && event.payload.kind === "error"));
});

test("no secrets in memory", async () => {
  const ws = await tempWorkspace();
  const now = 5_000_000;
  const secretKey = "sk-abcdefghijklmnopqrstuvwxyz123456";
  const secretEnv = "DEEPSEEK_API_KEY=supersecretvalue123";
  const evidence = createEvidence({ type: "file", ref: "src/a.ts", summary: "read", at: now });
  const state = emptyTaskState("goal");
  state.verifiedFacts.push({ claim: `key is ${secretKey}`, evidenceId: evidence.id, at: now });
  state.verifiedFacts.push({ claim: "normal verified fact", evidenceId: evidence.id, at: now });
  state.failedAttempts.push({ action: "run", approach: "a", reason: secretEnv, lesson: "retry", at: now });

  const project = new ProjectMemory(ws);
  await project.rememberVerifiedFacts(state, [evidence], now);
  const error = new ErrorMemory(ws);
  assert.equal(await error.remember("auth failed", secretEnv), undefined);
  await error.rememberFailedAttempts(state.failedAttempts, now);

  const raw = await fs.readFile(memoryFilePath(ws), "utf8");
  assert.ok(!raw.includes(secretKey));
  assert.ok(!raw.includes("supersecretvalue123"));
  assert.match(raw, /normal verified fact/);
  const data = await loadMemoryFile(memoryFilePath(ws));
  assert.equal(data.facts.length, 1);
  assert.equal(data.errors.length, 0);
});

test("agent run syncs verified facts and emits memory.retrieval", async () => {
  const ws = await tempWorkspace();
  const sessionId = "memory-sync";
  const now = Date.now();
  const evidence = createEvidence({ type: "file", ref: "src/a.ts", summary: "read", at: now });
  const state = emptyTaskState("fix parser");
  state.verifiedFacts.push({ claim: "parser module is src/parser.ts", evidenceId: evidence.id, at: now });
  const taskStore = new TaskStore(ws);
  await taskStore.saveEvidence(sessionId, [evidence]);
  await taskStore.saveTaskState(sessionId, state);

  const provider = new ScriptedProvider([textResult("done")]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    traceEnabled: true,
    memory: { enabled: true }
  });
  const result = await agent.run("fix parser", sessionId);
  assert.equal(result.status, "completed");

  const facts = await new ProjectMemory(ws).list();
  assert.equal(facts.length, 1);
  assert.equal(facts[0]!.claim, "parser module is src/parser.ts");
  assert.ok(provider.requests[0]!.messages.some(m => (m.content ?? "").includes("parser module is src/parser.ts")));
  const { events } = await readTrace(new SessionStore(ws).sessionPath(sessionId, "trace.jsonl"));
  assert.ok(events.some(event => event.type === "memory.retrieval" && event.payload.facts === 1));
});

test("memory config defaults and env override", async () => {
  const saved = process.env.DEEPFORGE_MEMORY_ENABLED;
  try {
    delete process.env.DEEPFORGE_MEMORY_ENABLED;
    const ws = await tempWorkspace();
    assert.deepEqual(loadConfig(ws).memory, { enabled: true });
    process.env.DEEPFORGE_MEMORY_ENABLED = "false";
    assert.deepEqual(loadConfig(ws).memory, { enabled: false });
  } finally {
    if (saved === undefined) delete process.env.DEEPFORGE_MEMORY_ENABLED;
    else process.env.DEEPFORGE_MEMORY_ENABLED = saved;
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { SessionStore, emptyRuntimeState } from "../../src/storage/session-store.js";
import { acquireSessionLock, SessionLockError } from "../../src/runtime/session-lock.js";
import { tempWorkspace } from "../helpers.js";

test("append + read round-trips events", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  await store.saveSessionMeta("s1", { task: "t", model: "m", workspace: ws });
  await store.saveMessage("s1", { role: "user", content: "hello" });
  const { events, corruptLines } = await store.read("s1");
  assert.equal(corruptLines, 0);
  assert.equal(events.length, 2);
  assert.equal(events[0]!.type, "session");
});

test("corrupt JSONL lines are skipped, not fatal", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  await store.saveMessage("s2", { role: "user", content: "ok" });
  const file = path.join(ws, ".deepforge", "sessions", "s2.jsonl");
  await fs.appendFile(file, "{broken json\n\n{\"also\":\"bad\"\n", "utf8");
  const { events, corruptLines } = await store.read("s2");
  assert.equal(corruptLines, 2);
  assert.equal(events.length, 1);
});

test("runtime state persists across store instances", async () => {
  const ws = await tempWorkspace();
  const s1 = new SessionStore(ws);
  const state = emptyRuntimeState();
  state.repeatCalls["read_file:{}"] = { count: 2, resultHash: "abc" };
  state.totals.requests = 5;
  await s1.saveRuntimeState("s3", state);

  const s2 = new SessionStore(ws); // simulate new process
  const { state: loaded, status } = await s2.loadRuntimeState("s3");
  assert.equal(status, "ok");
  assert.equal(loaded.repeatCalls["read_file:{}"]?.count, 2);
  assert.equal(loaded.totals.requests, 5);
});

test("loadRuntimeState distinguishes missing vs corrupt", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  const missing = await store.loadRuntimeState("nope");
  assert.equal(missing.status, "missing");
  assert.equal(missing.state.version, 1);

  const file = path.join(ws, ".deepforge", "sessions", "bad.state.json");
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, "{corrupt", "utf8");
  const corrupt = await store.loadRuntimeState("bad");
  assert.equal(corrupt.status, "corrupt");

  // Schema-invalid but parseable JSON is also corrupt.
  await fs.writeFile(path.join(ws, ".deepforge", "sessions", "bad2.state.json"), "{\"version\":99}", "utf8");
  assert.equal((await store.loadRuntimeState("bad2")).status, "corrupt");
});

test("session id traversal is rejected", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  await assert.rejects(() => store.saveMessage("../evil", { role: "user", content: "x" }), /Invalid session id/);
});

test("session lock prevents double acquisition", async () => {
  const ws = await tempWorkspace();
  const lock1 = acquireSessionLock(ws, "s-lock");
  assert.throws(() => acquireSessionLock(ws, "s-lock"), SessionLockError);
  lock1.release();
  const lock2 = acquireSessionLock(ws, "s-lock"); // works after release
  lock2.release();
});

test("stale lock from dead pid is broken", async () => {
  const ws = await tempWorkspace();
  const dir = path.join(ws, ".deepforge", "sessions");
  await fs.mkdir(dir, { recursive: true });
  // PID 999999 almost certainly does not exist. Backdate past the dead-PID
  // grace period so the lock counts as stale.
  const lockFile = path.join(dir, "s-stale.lock");
  await fs.writeFile(lockFile, JSON.stringify({ pid: 999999, sessionId: "s-stale" }), "utf8");
  const old = new Date(Date.now() - 120_000);
  await fs.utimes(lockFile, old, old);
  const lock = acquireSessionLock(ws, "s-stale");
  lock.release();
});

test("usage and status events round-trip", async () => {
  const ws = await tempWorkspace();
  const store = new SessionStore(ws);
  await store.saveUsage("s4", { promptTokens: 10, completionTokens: 5 }, "mock", 12);
  await store.saveState("s4", "completed");
  const usage = await store.getUsage("s4");
  assert.equal(usage.length, 1);
  assert.equal(usage[0]!.usage.promptTokens, 10);
  assert.equal(await store.getStatus("s4"), "completed");
});

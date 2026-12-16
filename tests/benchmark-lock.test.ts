import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { acquireBenchmarkLock, BenchmarkLockError } from "../src/benchmark/run-lock.js";

function tempRoot(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "deepforge-bench-lock-"));
}

test("rejects a second benchmark while the lock is held", () => {
  const root = tempRoot();
  try {
    const lock = acquireBenchmarkLock(root, "first");
    assert.throws(
      () => acquireBenchmarkLock(root, "second"),
      (error: unknown) => error instanceof BenchmarkLockError && /already running/.test(error.message)
    );
    lock.release();
    const next = acquireBenchmarkLock(root, "second");
    next.release();
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

test("reclaims a stale lock from a dead pid", () => {
  const root = tempRoot();
  try {
    fs.mkdirSync(path.join(root, ".deepforge"), { recursive: true });
    fs.writeFileSync(
      path.join(root, ".deepforge", "benchmark.lock"),
      JSON.stringify({ pid: 999999, token: "dead", tag: "old", at: new Date().toISOString() })
    );
    const lock = acquireBenchmarkLock(root, "fresh");
    const current = JSON.parse(fs.readFileSync(path.join(root, ".deepforge", "benchmark.lock"), "utf8"));
    assert.equal(current.pid, process.pid);
    lock.release();
    assert.equal(fs.existsSync(path.join(root, ".deepforge", "benchmark.lock")), false);
  } finally {
    fs.rmSync(root, { recursive: true, force: true });
  }
});

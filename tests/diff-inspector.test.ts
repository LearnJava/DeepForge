import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { diffEvidence, inspectDiff } from "../src/quality/diff-inspector.js";
import { tempWorkspace } from "./helpers.js";

const execFileAsync = promisify(execFile);

async function git(cwd: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd, windowsHide: true });
  return stdout;
}

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function initRepo(): Promise<string> {
  const ws = await tempWorkspace();
  await git(ws, "init", "-q");
  await git(ws, "config", "user.email", "test@example.com");
  await git(ws, "config", "user.name", "Test");
  await git(ws, "config", "core.autocrlf", "false");
  return ws;
}

async function commitAll(ws: string, message: string): Promise<void> {
  await git(ws, "add", "-A");
  await git(ws, "commit", "-q", "-m", message);
}

test("detects changed files", async () => {
  const ws = await initRepo();
  await write(ws, "a.ts", "line1\nline2\nline3\n");
  await write(ws, "b.ts", "export const b = 1;\n");
  await commitAll(ws, "init");

  await write(ws, "a.ts", "line1\nline2 changed\nline3\n");
  await write(ws, "b.ts", "export const b = 2;\nexport const c = 3;\n");
  await git(ws, "add", "b.ts");

  const analysis = await inspectDiff(ws);
  assert.deepEqual(analysis.changedFiles.map(f => f.path), ["a.ts", "b.ts"]);
  const a = analysis.changedFiles[0]!;
  const b = analysis.changedFiles[1]!;
  assert.equal(a.insertions, 1);
  assert.equal(a.deletions, 1);
  assert.equal(a.inScope, true);
  assert.equal(b.insertions, 2);
  assert.equal(b.deletions, 1);
  assert.equal(b.inScope, true);
  assert.match(analysis.summary, /^2 files changed, 3 insertions\(\+\), 2 deletions\(-\)$/);

  const ev = diffEvidence(analysis, 123);
  assert.equal(ev.type, "diff");
  assert.ok(ev.id.startsWith("ev_"));
  assert.match(ev.summary, /2 files changed/);
});

test("identifies out-of-scope", async () => {
  const ws = await initRepo();
  await write(ws, "declared.ts", "export const a = 1;\n");
  await write(ws, "rogue.ts", "export const b = 1;\n");
  await commitAll(ws, "init");

  await write(ws, "declared.ts", "export const a = 2;\n");
  await write(ws, "rogue.ts", "export const b = 2;\n");

  const byChangedFiles = await inspectDiff(ws, {
    changedFiles: [{ path: "declared.ts", reason: "write_file" }]
  });
  assert.equal(byChangedFiles.changedFiles.find(f => f.path === "declared.ts")!.inScope, true);
  assert.equal(byChangedFiles.changedFiles.find(f => f.path === "rogue.ts")!.inScope, false);
  assert.deepEqual(byChangedFiles.outOfScope, ["rogue.ts"]);

  const byPlan = await inspectDiff(ws, {
    plan: [{ description: "Edit declared.ts and verify" }]
  });
  assert.deepEqual(byPlan.outOfScope, ["rogue.ts"]);
});

test("flags large changes", async () => {
  const ws = await initRepo();
  await write(ws, "big.ts", "start\n");
  await write(ws, "small.ts", "small\n");
  await write(ws, ".env", "A=1\n");
  await commitAll(ws, "init");

  const added = Array.from({ length: 500 }, (_, i) => `line${i}`).join("\n");
  await write(ws, "big.ts", `start\n${added}\n`);
  await write(ws, "small.ts", "small changed\n");
  await write(ws, ".env", "A=2\n");

  const analysis = await inspectDiff(ws);
  const big = analysis.suspicious.find(s => s.path === "big.ts");
  assert.ok(big, "large file should be flagged");
  assert.match(big.reason, /large change/);
  assert.equal(big.severity, "medium");
  const env = analysis.suspicious.find(s => s.path === ".env");
  assert.ok(env, "forbidden path should be flagged");
  assert.match(env.reason, /forbidden path/);
  assert.equal(env.severity, "high");
  assert.equal(analysis.suspicious.some(s => s.path === "small.ts"), false);
});

test("parses hunks", async () => {
  const ws = await initRepo();
  const lines = Array.from({ length: 12 }, (_, i) => `line${i + 1}`);
  await write(ws, "sample.ts", `${lines.join("\n")}\n`);
  await commitAll(ws, "init");

  const changed = [...lines];
  changed[1] = "line2 changed";
  changed[10] = "line11 changed";
  await write(ws, "sample.ts", `${changed.join("\n")}\n`);

  const analysis = await inspectDiff(ws);
  assert.equal(analysis.changedFiles.length, 1);
  const file = analysis.changedFiles[0]!;
  assert.equal(file.hunks.length, 2);

  const first = file.hunks[0]!;
  assert.equal(first.oldStart, 2);
  assert.equal(first.oldLines, 1);
  assert.equal(first.newStart, 2);
  assert.equal(first.newLines, 1);
  assert.deepEqual(first.added, ["line2 changed"]);
  assert.deepEqual(first.removed, ["line2"]);
  assert.match(first.header, /^@@ -2 \+2 @@/);

  const second = file.hunks[1]!;
  assert.equal(second.oldStart, 11);
  assert.equal(second.newStart, 11);
  assert.deepEqual(second.added, ["line11 changed"]);
  assert.deepEqual(second.removed, ["line11"]);
});

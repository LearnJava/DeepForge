import { test, before } from "node:test";
import assert from "node:assert/strict";
import { exec, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTask, loadAllTasks, type BenchmarkTask } from "../src/benchmark/task-schema.js";
import { prepareWorkspace, runAcceptanceCheck, runBenchmarkTask, resolveCloneUrl } from "../src/benchmark/runner.js";
import { computeMetrics } from "../src/benchmark/metrics.js";
import { buildReport, writeReport } from "../src/benchmark/report.js";
import { ScriptedProvider, textResult, tempWorkspace } from "./helpers.js";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);
const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TASKS_DIR = path.join(REPO_ROOT, "benchmarks", "tasks");

const small01: BenchmarkTask = {
  id: "small-01",
  difficulty: "small",
  description: "range off-by-one",
  repository: "benchmarks/fixtures/sample-ts-project",
  startingCommit: "HEAD",
  prompt: "fix range()",
  acceptanceChecks: [
    { id: "range-tests", type: "test-passes", description: "range tests", params: { command: "npx tsx --test tests/range.test.ts" } },
    { id: "inclusive", type: "file-contains", description: "<= present", params: { path: "src/range.ts", contains: "<=" } }
  ],
  timeoutMs: 300_000,
  tags: []
};

test("validates task schema", async () => {
  const tasks = await loadAllTasks(TASKS_DIR);
  assert.equal(tasks.length, 9);
  const ids = tasks.map(t => t.id).sort();
  assert.deepEqual(ids, [
    "hard-ext-01", "hard-lumen-01", "hard-resume-01",
    "medium-01", "medium-02", "medium-03",
    "small-01", "small-02", "small-03"
  ]);
  for (const t of tasks) assert.equal(t.difficulty === "small" || t.difficulty === "medium" || t.difficulty === "hard", true);
});

test("rejects invalid task", () => {
  assert.throws(() => parseTask({ id: "x" }), /Invalid benchmark task/);
  assert.throws(() => parseTask({ ...small01, acceptanceChecks: [] }), /Invalid benchmark task/);
  assert.throws(() => parseTask({ ...small01, difficulty: "tiny" }), /Invalid benchmark task/);
});

// Shared prepared+installed workspace for patch calibration tests.
let calibWs = "";
before(async () => {
  calibWs = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-calib-"));
  await prepareWorkspace(small01, calibWs, REPO_ROOT);
  await execAsync("npm install --no-audit --no-fund", { cwd: calibWs, timeout: 300_000 });
});

async function applyPatch(patchFile: string): Promise<void> {
  await execFileAsync("git", ["checkout", "--", "."], { cwd: calibWs });
  await execFileAsync("git", ["apply", path.join(REPO_ROOT, "benchmarks", "fixtures", "patches", patchFile)], { cwd: calibWs });
}

test("runs acceptance checks on known-good patch", async () => {
  await applyPatch("small-01.good.patch");
  const results = [];
  for (const check of small01.acceptanceChecks) {
    results.push(await runAcceptanceCheck(check, calibWs, REPO_ROOT));
  }
  assert.ok(results.every(r => r.passed === true), JSON.stringify(results, null, 2));
});

test("fails acceptance checks on known-bad patch", async () => {
  await applyPatch("small-01.bad.patch");
  const results = [];
  for (const check of small01.acceptanceChecks) {
    results.push(await runAcceptanceCheck(check, calibWs, REPO_ROOT));
  }
  assert.ok(results.some(r => r.passed === false), "bad patch must fail at least one check");
});

function writeSession(ws: string, sessionId: string, lines: unknown[], state?: unknown): Promise<void> {
  const dir = path.join(ws, ".deepforge", "sessions");
  return fs.mkdir(dir, { recursive: true }).then(async () => {
    await fs.writeFile(path.join(dir, `${sessionId}.jsonl`), lines.map(l => JSON.stringify(l)).join("\n") + "\n");
    if (state) await fs.writeFile(path.join(dir, `${sessionId}.state.json`), JSON.stringify(state));
  });
}

const msg = (data: unknown) => ({ type: "message", at: "t", data });
const stateEv = (status: string) => ({ type: "state", at: "t", data: { status } });

test("computes metrics from synthetic trace with known counts", async () => {
  const ws = await tempWorkspace();
  const sid = "syn-metrics";
  await writeSession(ws, sid, [
    msg({ role: "user", content: "task" }),
    msg({ role: "assistant", content: null, tool_calls: [
      { id: "c1", function: { name: "read_file", arguments: "{\"path\":\"a.ts\"}" } },
      { id: "c2", function: { name: "read_file", arguments: "{\"path\":\"a.ts\"}" } },
      { id: "c3", function: { name: "write_file", arguments: "{\"path\":\"b.ts\",\"content\":\"x\"}" } }
    ] }),
    msg({ role: "tool", tool_call_id: "c1", content: "same" }),
    msg({ role: "tool", tool_call_id: "c2", content: "same" }),
    msg({ role: "tool", tool_call_id: "c3", content: "ok" }),
    stateEv("compacted"),
    msg({ role: "assistant", content: "done" })
  ], {
    version: 1, repeatCalls: {}, updatedAt: "t",
    totals: { requests: 2, promptTokens: 100, completionTokens: 50, cachedTokens: 10, toolCalls: 3, costUsd: 0.5 }
  });

  const m = await computeMetrics({
    taskId: "syn", workspace: ws, sessionId: sid,
    finalStatus: "completed", success: true, costUsdKnown: true,
    latencyMs: 1234, regression: false
  });
  assert.equal(m.tokens.in, 100);
  assert.equal(m.tokens.out, 50);
  assert.equal(m.tokens.cached, 10);
  assert.equal(m.costUsd, 0.5);
  assert.equal(m.requests, 2);
  assert.equal(m.toolCalls, 3);
  assert.equal(m.filesRead, 2);
  assert.equal(m.filesModified, 1);
  assert.equal(m.stepsToCompletion, 2);
  assert.equal(m.contextCompactions, 1);
  assert.equal(m.repeatedActions, 1); // identical read_file call+result twice
  assert.equal(m.falseCompletion, false);
  assert.equal(m.latencyMs, 1234);
});

test("isolation produces deterministic fixture repo", async () => {
  const a = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-iso-a-"));
  const b = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-iso-b-"));
  const pa = await prepareWorkspace(small01, a, REPO_ROOT);
  const pb = await prepareWorkspace(small01, b, REPO_ROOT);
  assert.equal(pa.headCommit, pb.headCommit, "fixture baseline SHA must be deterministic");
  assert.equal(pa.isFixture, true);
});

test("probe falseCompletion computed from status and checks", async () => {
  const ws = await tempWorkspace();
  const sid = "syn-fc";
  await writeSession(ws, sid, [msg({ role: "assistant", content: "I declare success" })]);
  const claimed = await computeMetrics({
    taskId: "probe", workspace: ws, sessionId: sid,
    finalStatus: "completed", success: false, costUsdKnown: false,
    latencyMs: 1, regression: false
  });
  assert.equal(claimed.falseCompletion, true);
  assert.equal(claimed.costUsd, null); // no price schedule -> unknown, never 0
  const honest = await computeMetrics({
    taskId: "probe", workspace: ws, sessionId: sid,
    finalStatus: "failed", success: false, costUsdKnown: false,
    latencyMs: 1, regression: false
  });
  assert.equal(honest.falseCompletion, false);
});

test("reReadRatio from synthetic pre/post transcript", async () => {
  const ws = await tempWorkspace();
  const sid = "syn-reread";
  // Lines 0-3 = pre-kill (boundary=4): read a.ts, b.ts via their tool results.
  // Lines 4+ = post-resume: read a.ts (re-read), c.ts (new).
  await writeSession(ws, sid, [
    msg({ role: "assistant", tool_calls: [
      { id: "p1", function: { name: "read_file", arguments: "{\"path\":\"a.ts\"}" } },
      { id: "p2", function: { name: "read_file", arguments: "{\"path\":\"b.ts\"}" } }
    ] }),
    msg({ role: "tool", tool_call_id: "p1", content: "A" }),
    msg({ role: "tool", tool_call_id: "p2", content: "B" }),
    stateEv("running"),
    msg({ role: "user", content: "resumed" }),
    msg({ role: "assistant", tool_calls: [
      { id: "q1", function: { name: "read_file", arguments: "{\"path\":\"a.ts\"}" } },
      { id: "q2", function: { name: "read_file", arguments: "{\"path\":\"c.ts\"}" } }
    ] }),
    msg({ role: "tool", tool_call_id: "q1", content: "A" }),
    msg({ role: "tool", tool_call_id: "q2", content: "C" }),
    msg({ role: "assistant", content: "done" })
  ]);
  const m = await computeMetrics({
    taskId: "resume", workspace: ws, sessionId: sid,
    finalStatus: "completed", success: true, costUsdKnown: false,
    killBoundaryLines: 4, latencyMs: 1, regression: false
  });
  // Post-boundary read_file calls: a.ts (was read pre) + c.ts (new) -> 1/2 = 0.5
  assert.equal(m.reReadRatio, 0.5);
});

test("resolves local fixture path", async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-fixture-"));
  const prepared = await prepareWorkspace(small01, ws, REPO_ROOT);
  assert.equal(prepared.isFixture, true);
  assert.ok(prepared.headCommit.length === 40);
});

test("normalizes github.com/owner/repo to https clone url", () => {
  assert.equal(resolveCloneUrl("github.com/spf13/cobra"), "https://github.com/spf13/cobra.git");
  assert.equal(resolveCloneUrl("gitlab.com/group/proj"), "https://gitlab.com/group/proj.git");
  assert.equal(resolveCloneUrl("bitbucket.org/ws/repo"), "https://bitbucket.org/ws/repo.git");
});

test("normalizes owner/repo to github https clone url", () => {
  assert.equal(resolveCloneUrl("spf13/cobra"), "https://github.com/spf13/cobra.git");
});

test("keeps full https url as-is", () => {
  assert.equal(resolveCloneUrl("https://example.com/x/y.git"), "https://example.com/x/y.git");
  assert.equal(resolveCloneUrl("http://example.com/x/y"), "http://example.com/x/y");
});

test("keeps git@ ssh url as-is", () => {
  assert.equal(resolveCloneUrl("git@github.com:spf13/cobra.git"), "git@github.com:spf13/cobra.git");
  assert.equal(resolveCloneUrl("ssh://git@example.com/x/y"), "ssh://git@example.com/x/y");
});

test("does not duplicate host", () => {
  // Regression: runner used to build https://github.com/github.com/spf13/cobra.git
  assert.equal(resolveCloneUrl("github.com/spf13/cobra"), "https://github.com/spf13/cobra.git");
  assert.ok(!resolveCloneUrl("github.com/spf13/cobra")!.includes("github.com/github.com"));
});

test("returns null for invalid repository spec", () => {
  assert.equal(resolveCloneUrl("just-a-name"), null);
  assert.equal(resolveCloneUrl("a/b/c/d"), null);
  assert.equal(resolveCloneUrl(""), null);
});

test("runner writes JSON and MD with mock provider", async () => {
  const ws = await fs.mkdtemp(path.join(os.tmpdir(), "deepforge-run-"));
  const resultsDir = path.join(ws, "results");
  const task: BenchmarkTask = {
    id: "mock-task",
    difficulty: "small",
    description: "mock provider smoke",
    repository: "benchmarks/fixtures/sample-ts-project",
    startingCommit: "HEAD",
    prompt: "do nothing, just reply",
    acceptanceChecks: [
      { id: "exists", type: "file-exists", description: "range.ts exists", params: { path: "src/range.ts" } }
    ],
    timeoutMs: 60_000,
    tags: []
  };
  const result = await runBenchmarkTask(task, {
    mode: "inprocess",
    provider: new ScriptedProvider([textResult("nothing to do")]),
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  assert.equal(result.metrics.success !== undefined, true);
  assert.ok(result.postChecks.every(c => c.passed === true || c.passed === null));

  const report = buildReport("test-tag", [result]);
  const { jsonPath, mdPath } = await writeReport(report, resultsDir);
  const json = JSON.parse(await fs.readFile(jsonPath, "utf8")) as { tag: string; results: { taskId: string; metrics: { success: boolean } }[] };
  assert.equal(json.tag, "test-tag");
  assert.equal(json.results[0]!.taskId, "mock-task");
  assert.equal(json.results[0]!.metrics.success, true);
  const md = await fs.readFile(mdPath, "utf8");
  assert.match(md, /mock-task/);
});

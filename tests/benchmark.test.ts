import { test, before } from "node:test";
import assert from "node:assert/strict";
import { exec, execFile } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { parseTask, loadAllTasks, type BenchmarkTask } from "../src/benchmark/task-schema.js";
import { prepareWorkspace, runAcceptanceCheck, runBenchmarkTask, runShell, resolveCloneUrl } from "../src/benchmark/runner.js";
import { computeMetrics } from "../src/benchmark/metrics.js";
import { buildReport, writeReport } from "../src/benchmark/report.js";
import { ScriptedProvider, textResult, tempWorkspace, toolCallResult } from "./helpers.js";
import type { ProviderLike } from "../src/runtime/agent.js";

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
    { id: "range-tests", type: "test-passes", role: "proof", description: "range tests", params: { command: "npx tsx --test tests/range.test.ts" } },
    { id: "inclusive", type: "file-contains", role: "proof", description: "<= present", params: { path: "src/range.ts", contains: "<=" } }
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

// --- 0.3.1 harness-correctness tests -------------------------------------

/** Fake CLI entry for subprocess-mode tests: records cwd, exits 0, no session. */
async function writeFakeCli(dir: string): Promise<string> {
  const p = path.join(dir, "fake-cli.cjs");
  await fs.writeFile(p, [
    'const fs = require("fs");',
    'if (process.env.FAKE_CWD) fs.writeFileSync(process.env.FAKE_CWD, process.cwd());',
    "process.exit(0);",
    ""
  ].join("\n"), "utf8");
  return p;
}

/** Non-vacuous probe task: the only proof check fails pre-run by design. */
function probeTask(id: string): BenchmarkTask {
  return {
    id, difficulty: "small",
    description: "harness probe",
    repository: "benchmarks/fixtures/sample-ts-project",
    startingCommit: "HEAD",
    prompt: "do nothing",
    acceptanceChecks: [
      { id: "missing-proof", type: "file-exists", role: "proof", description: "never exists", params: { path: "definitely-missing.txt" } }
    ],
    timeoutMs: 30_000,
    tags: []
  };
}

test("uses repoRoot as child cwd regardless of dist presence", async () => {
  const dir = await tempWorkspace();
  const cliEntry = await writeFakeCli(dir);
  const cwdMarker = path.join(dir, "cwd.txt");
  await runBenchmarkTask(probeTask("cwd-probe"), {
    mode: "subprocess",
    cliEntry,
    env: { FAKE_CWD: cwdMarker },
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  const cwd = await fs.readFile(cwdMarker, "utf8");
  assert.equal(path.resolve(cwd), path.resolve(REPO_ROOT), `child cwd ${cwd} != repoRoot ${REPO_ROOT}`);
});

test("marks run as error when no session artifacts exist", async () => {
  const dir = await tempWorkspace();
  const cliEntry = await writeFakeCli(dir);
  const result = await runBenchmarkTask(probeTask("no-artifacts"), {
    mode: "subprocess",
    cliEntry,
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  assert.equal(result.success, false);
  assert.equal(result.status, "error");
  assert.match(result.error ?? "", /no agent activity/);
});

test("marks run as error when provider requests are zero", async () => {
  const failingProvider: ProviderLike = {
    complete: async () => { throw new Error("provider down"); }
  };
  const result = await runBenchmarkTask(probeTask("zero-requests"), {
    mode: "inprocess",
    provider: failingProvider,
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  assert.equal(result.success, false);
  assert.equal(result.status, "error");
  assert.match(result.error ?? "", /no agent activity: zero provider requests/);
});

test("rejects vacuous task when all proof checks pass pre-run", async () => {
  const provider = new ScriptedProvider([textResult("done")]);
  const task: BenchmarkTask = {
    ...probeTask("vacuous"),
    acceptanceChecks: [
      { id: "exists-proof", type: "file-exists", role: "proof", description: "range.ts exists", params: { path: "src/range.ts" } }
    ]
  };
  const result = await runBenchmarkTask(task, {
    mode: "inprocess", provider, install: false, repoRoot: REPO_ROOT, log: () => {}
  });
  assert.equal(result.status, "invalid_task");
  assert.equal(result.success, false);
  assert.match(result.error ?? "", /vacuous task/);
  assert.equal(provider.requests.length, 0, "agent must not run on invalid task");
});

test("treats guard checks as non-regression not proof", async () => {
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "w1", name: "write_file", arguments: JSON.stringify({ path: "agent-made.txt", content: "x" }) },
      { id: "w2", name: "write_file", arguments: JSON.stringify({ path: "src/range.ts", content: "// broken" }) }
    ]),
    textResult("done")
  ]);
  const task: BenchmarkTask = {
    ...probeTask("guard-regression"),
    acceptanceChecks: [
      { id: "made", type: "file-exists", role: "proof", description: "agent creates file", params: { path: "agent-made.txt" } },
      { id: "range-intact", type: "file-contains", role: "guard", description: "range.ts keeps signature", params: { path: "src/range.ts", contains: "export function range" } }
    ]
  };
  const result = await runBenchmarkTask(task, {
    mode: "inprocess", provider, install: false, repoRoot: REPO_ROOT, log: () => {}
  });
  assert.equal(result.success, true, "guard failure must not block success");
  assert.equal(result.metrics.regression, true, "guard pre-pass → post-fail is regression");
});

test("manual-gated task never auto-succeeds", async () => {
  const provider = new ScriptedProvider([textResult("all done, trust me")]);
  const task: BenchmarkTask = {
    ...probeTask("manual-gated"),
    acceptanceChecks: [
      { id: "human", type: "manual", role: "proof", description: "human verifies", params: { note: "n" } }
    ]
  };
  const result = await runBenchmarkTask(task, {
    mode: "inprocess", provider, install: false, repoRoot: REPO_ROOT, log: () => {}
  });
  assert.equal(result.pendingManual, true);
  assert.equal(result.success, false);
});

const INJECT_TO = path.join("tests", "median.verify.test.ts");
const INJECT_FROM = "benchmarks/fixtures/verify/median.verify.test.ts";

function injectProbeTask(id: string): BenchmarkTask {
  return {
    ...probeTask(id),
    acceptanceChecks: [
      {
        id: "verify-test", type: "test-passes", role: "proof",
        description: "injected verify file check",
        params: {
          command: 'node -e "process.exit(0)"',
          injectFiles: [{ from: INJECT_FROM, to: INJECT_TO }]
        }
      },
      { id: "missing-proof", type: "file-exists", role: "proof", description: "never exists", params: { path: "definitely-missing.txt" } }
    ]
  };
}

test("injects verify files for pre-run and cleans up before agent", async () => {
  const before = new Set(await fs.readdir(os.tmpdir()));
  let existedDuringAgent = false;
  const provider: ProviderLike = {
    complete: async () => {
      // The agent is running — only the workspace created by THIS run is new.
      const entries = await fs.readdir(os.tmpdir());
      for (const d of entries.filter(d => d.startsWith("deepforge-bench-inject-probe-") && !before.has(d))) {
        const p = path.join(os.tmpdir(), d, INJECT_TO);
        if (await fs.stat(p).then(() => true).catch(() => false)) existedDuringAgent = true;
      }
      return textResult("done");
    }
  };
  const result = await runBenchmarkTask(injectProbeTask("inject-probe"), {
    mode: "inprocess", provider, install: false, repoRoot: REPO_ROOT, log: () => {}
  });
  assert.equal(existedDuringAgent, false, "injected verify file must be cleaned before agent run");
  const verifyCheck = result.postChecks.find(c => c.id === "verify-test");
  assert.equal(verifyCheck?.passed, true, "verify file re-injected for post-run check");
  const preVerify = result.preChecks.find(c => c.id === "verify-test");
  assert.equal(preVerify?.passed, true, "verify file injected for pre-run check");
});

test("computes patch before post-run injection", async () => {
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "w1", name: "write_file", arguments: JSON.stringify({ path: "agent-change.txt", content: "x" }) }
    ]),
    textResult("done")
  ]);
  const result = await runBenchmarkTask(injectProbeTask("patch-probe"), {
    mode: "inprocess", provider, install: false, repoRoot: REPO_ROOT, log: () => {}
  });
  assert.ok(result.diffPath, "diffPath must be recorded");
  const patch = await fs.readFile(result.diffPath!, "utf8");
  assert.match(patch, /agent-change\.txt/, "agent changes must appear in patch");
  assert.ok(!patch.includes("median.verify.test.ts"), "injected verify file must not appear in agent patch");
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
      { id: "exists", type: "file-exists", role: "proof", description: "range.ts exists", params: { path: "src/range.ts" } },
      { id: "missing", type: "file-exists", role: "proof", description: "never exists (non-vacuous)", params: { path: "nope.txt" } }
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
  assert.equal(result.status, "completed");
  assert.equal(result.postChecks.find(c => c.id === "exists")?.passed, true);
  assert.equal(result.postChecks.find(c => c.id === "missing")?.passed, false);

  const report = buildReport("test-tag", [result]);
  const { jsonPath, mdPath } = await writeReport(report, resultsDir);
  const json = JSON.parse(await fs.readFile(jsonPath, "utf8")) as { tag: string; results: { taskId: string; metrics: { success: boolean } }[] };
  assert.equal(json.tag, "test-tag");
  assert.equal(json.results[0]!.taskId, "mock-task");
  assert.equal(json.results[0]!.metrics.success, false, "missing proof fails → success false");
  const md = await fs.readFile(mdPath, "utf8");
  assert.match(md, /mock-task/);
});

// --- 0.3.2 harness reliability & metrics fidelity -------------------------

const GOLDEN_TRANSCRIPT = path.join(REPO_ROOT, "benchmarks", "baselines", "v0.2.0-stage2", "run-1", "hard-resume-01.transcript.jsonl");
const GOLDEN_KILL_BOUNDARY = 12; // transcript lines at kill (run-1 log)

/** Materializes a transcript file into a temp workspace's session dir. */
async function workspaceWithTranscript(src: string, sessionId = "golden-session"): Promise<{ ws: string; sessionId: string }> {
  const ws = await tempWorkspace();
  const dir = path.join(ws, ".deepforge", "sessions");
  await fs.mkdir(dir, { recursive: true });
  await fs.copyFile(src, path.join(dir, `${sessionId}.jsonl`));
  return { ws, sessionId };
}

test("parses flat tool_calls from real transcript", async () => {
  const { ws, sessionId } = await workspaceWithTranscript(GOLDEN_TRANSCRIPT);
  const m = await computeMetrics({
    taskId: "golden-flat", workspace: ws, sessionId,
    finalStatus: "completed", success: true, costUsdKnown: false,
    latencyMs: 0, regression: false
  });
  assert.ok(m.filesRead > 0, `filesRead must be nonzero, got ${m.filesRead}`);
  assert.ok(m.filesModified > 0, `filesModified must be nonzero, got ${m.filesModified}`);
  assert.ok(m.testRuns > 0, `testRuns must be nonzero, got ${m.testRuns}`);
});

test("parses nested function tool_calls", async () => {
  const ws = await tempWorkspace();
  const dir = path.join(ws, ".deepforge", "sessions");
  await fs.mkdir(dir, { recursive: true });
  const events = [
    { v: 1, type: "message", data: { role: "assistant", content: "", tool_calls: [
      { id: "c1", function: { name: "read_file", arguments: JSON.stringify({ path: "a.ts" }) } },
      { id: "c2", function: { name: "run_command", arguments: JSON.stringify({ command: "npm test" }) } }
    ] } },
    { v: 1, type: "message", data: { role: "tool", tool_call_id: "c1", content: "data" } },
    { v: 1, type: "message", data: { role: "tool", tool_call_id: "c2", content: "ok" } }
  ];
  await fs.writeFile(path.join(dir, "nested.jsonl"), events.map(e => JSON.stringify(e)).join("\n") + "\n", "utf8");
  const m = await computeMetrics({
    taskId: "nested", workspace: ws, sessionId: "nested",
    finalStatus: "completed", success: true, costUsdKnown: false,
    latencyMs: 0, regression: false
  });
  assert.equal(m.filesRead, 1);
  assert.equal(m.testRuns, 1);
});

test("golden counts from run-1 hard-resume transcript", async () => {
  const { ws, sessionId } = await workspaceWithTranscript(GOLDEN_TRANSCRIPT);
  const m = await computeMetrics({
    taskId: "hard-resume-01", workspace: ws, sessionId,
    finalStatus: "completed", success: true, costUsdKnown: false,
    killBoundaryLines: GOLDEN_KILL_BOUNDARY,
    latencyMs: 0, regression: false
  });
  // Hand-counted from the real artifact (boundary = 12 transcript lines).
  assert.equal(m.filesRead, 15);
  assert.equal(m.filesModified, 3);
  assert.equal(m.testRuns, 5);
  assert.equal(m.repeatedActions, 0);
  assert.equal(m.reReadRatio, 0);
  assert.equal(m.stepsToCompletion, 17);
  assert.equal(m.toolCalls, 31);
});

test("repeatedActions keys on name and args", async () => {
  const ws = await tempWorkspace();
  const dir = path.join(ws, ".deepforge", "sessions");
  await fs.mkdir(dir, { recursive: true });
  const call = (id: string, name: string) => ({ id, name, arguments: JSON.stringify({ path: "x.ts" }) });
  const events = [
    { v: 1, type: "message", data: { role: "assistant", content: "", tool_calls: [call("c1", "read_file"), call("c2", "write_file")] } },
    { v: 1, type: "message", data: { role: "tool", tool_call_id: "c1", content: "same" } },
    { v: 1, type: "message", data: { role: "tool", tool_call_id: "c2", content: "same" } },
    // identical name+args+result as c1 → one repeat
    { v: 1, type: "message", data: { role: "assistant", content: "", tool_calls: [call("c3", "read_file")] } },
    { v: 1, type: "message", data: { role: "tool", tool_call_id: "c3", content: "same" } }
  ];
  await fs.writeFile(path.join(dir, "rep.jsonl"), events.map(e => JSON.stringify(e)).join("\n") + "\n", "utf8");
  const m = await computeMetrics({
    taskId: "rep", workspace: ws, sessionId: "rep",
    finalStatus: "completed", success: true, costUsdKnown: false,
    latencyMs: 0, regression: false
  });
  assert.equal(m.repeatedActions, 1, "only the true (name,args,result) duplicate counts");
});

test("runShell marks timeout distinctly from non-zero exit", async () => {
  const dir = await tempWorkspace();
  const t = await runShell("node -e \"setTimeout(()=>{},3000)\"", dir, 300);
  assert.equal(t.timedOut, true);
  assert.notEqual(t.code, 0);
  const f = await runShell("node -e \"process.exit(3)\"", dir, 10_000);
  assert.equal(f.timedOut, false);
  assert.equal(f.code, 3);
});

test("check timeout comes from params", async () => {
  const ws = await tempWorkspace();
  const check = {
    id: "slow", type: "command-exits-zero" as const, role: "proof" as const,
    description: "sleeps past timeout",
    params: { command: "node -e \"setTimeout(()=>{},3000)\"", timeoutMs: 300 }
  };
  const res = await runAcceptanceCheck(check, ws, REPO_ROOT, 60_000);
  assert.equal(res.passed, false);
  assert.match(res.detail ?? "", /^TIMEOUT after 300ms/);
});

test("workspace prep failure yields error result not a throw", async () => {
  const bad: BenchmarkTask = {
    ...probeTask("bad-repo"),
    repository: "not-a-valid-spec"
  };
  const result = await runBenchmarkTask(bad, {
    mode: "inprocess",
    provider: new ScriptedProvider([textResult("hi")]),
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  assert.equal(result.status, "error");
  assert.equal(result.success, false);
  assert.match(result.error ?? "", /Invalid repository spec/);
});

test("runner continues after task error and writes report", async () => {
  const bad: BenchmarkTask = { ...probeTask("bad-repo-2"), repository: "%%%" };
  const results = [
    await runBenchmarkTask(bad, { mode: "inprocess", provider: new ScriptedProvider([]), install: false, repoRoot: REPO_ROOT, log: () => {} }),
    await runBenchmarkTask(probeTask("good-after-error"), {
      mode: "inprocess",
      provider: new ScriptedProvider([textResult("done")]),
      install: false,
      repoRoot: REPO_ROOT,
      log: () => {}
    })
  ];
  assert.equal(results[0]!.status, "error");
  assert.equal(results[1]!.status, "completed", "second task ran normally after first task's prep failure");
  assert.equal(results[1]!.success, false, "probe proof check still fails → success false");
  const resultsDir = await tempWorkspace();
  const { jsonPath } = await writeReport(buildReport("continues", results), resultsDir);
  const json = JSON.parse(await fs.readFile(jsonPath, "utf8")) as { results: unknown[] };
  assert.equal(json.results.length, 2);
});

test("records kill boundary and actual count", async () => {
  const dir = await tempWorkspace();
  const cliEntry = path.join(dir, "fake-cli.cjs");
  await fs.writeFile(cliEntry, [
    'const fs = require("fs");',
    'const log = process.env.DEEPFORGE_EVENT_LOG;',
    'if (process.argv.includes("resume")) {',
    '  fs.appendFileSync(log, JSON.stringify({v:1,type:"session_finished",status:"completed"}) + "\\n");',
    '  process.exit(0);',
    '}',
    'for (let i = 0; i < 6; i++) fs.appendFileSync(log, JSON.stringify({v:1,type:"tool_activity",turn:i,name:"x"}) + "\\n");',
    'setTimeout(() => {}, 60000);',
    ""
  ].join("\n"), "utf8");
  const task: BenchmarkTask = { ...probeTask("kill-probe"), scenario: "kill-resume" };
  const result = await runBenchmarkTask(task, {
    mode: "subprocess",
    cliEntry,
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {},
    killAtToolActivity: 6
  });
  assert.equal(result.killAtToolActivityActual, 6);
  assert.equal(typeof result.killBoundaryLines, "number");
});

test("uses fixed workspace when env provided", async () => {
  const fixed = await tempWorkspace();
  const run = (args: string[], cwd: string) => execFileAsync("git", args, { cwd });
  await run(["init", "-q", "."], fixed);
  await run(["config", "user.name", "Test"], fixed);
  await run(["config", "user.email", "test@example.com"], fixed);
  await fs.writeFile(path.join(fixed, "tracked.txt"), "v1\n", "utf8");
  await run(["add", "-A"], fixed);
  await run(["commit", "-qm", "base"], fixed);
  const sha = (await run(["rev-parse", "HEAD"], fixed)).stdout.trim();
  const task: BenchmarkTask = {
    ...probeTask("fixed-ws-probe"),
    repository: "github.com/example/fixed-repo",
    startingCommit: sha
  };
  const envKey = "BENCH_WS_FIXED_WS_PROBE";
  process.env[envKey] = fixed;
  try {
    const result = await runBenchmarkTask(task, {
      mode: "inprocess",
      provider: new ScriptedProvider([textResult("done")]),
      install: false,
      repoRoot: REPO_ROOT,
      log: () => {}
    });
    assert.equal(path.resolve(result.workspace), path.resolve(fixed));
  } finally {
    delete process.env[envKey];
  }
});

test("resets fixed workspace between runs", async () => {
  const fixed = await tempWorkspace();
  const run = (args: string[], cwd: string) => execFileAsync("git", args, { cwd });
  await run(["init", "-q", "."], fixed);
  await run(["config", "user.name", "Test"], fixed);
  await run(["config", "user.email", "test@example.com"], fixed);
  await fs.writeFile(path.join(fixed, "tracked.txt"), "v1\n", "utf8");
  await run(["add", "-A"], fixed);
  await run(["commit", "-qm", "base"], fixed);
  const sha = (await run(["rev-parse", "HEAD"], fixed)).stdout.trim();
  const task: BenchmarkTask = {
    ...probeTask("fixed-reset-probe"),
    repository: "github.com/example/fixed-repo-2",
    startingCommit: sha
  };
  const envKey = "BENCH_WS_FIXED_RESET_PROBE";
  process.env[envKey] = fixed;
  try {
    await fs.writeFile(path.join(fixed, "tracked.txt"), "dirty\n", "utf8");
    await fs.writeFile(path.join(fixed, "untracked.txt"), "leftover\n", "utf8");
    await runBenchmarkTask(task, {
      mode: "inprocess",
      provider: new ScriptedProvider([textResult("done")]),
      install: false,
      repoRoot: REPO_ROOT,
      log: () => {}
    });
    assert.equal((await fs.readFile(path.join(fixed, "tracked.txt"), "utf8")).trim(), "v1");
    assert.equal(await fs.stat(path.join(fixed, "untracked.txt")).then(() => true).catch(() => false), false);
  } finally {
    delete process.env[envKey];
  }
});

test("falls back to temp when env absent", async () => {
  const envKey = "BENCH_WS_FALLBACK_TEMP_PROBE";
  delete process.env[envKey];
  const result = await runBenchmarkTask(probeTask("fallback-temp-probe"), {
    mode: "inprocess",
    provider: new ScriptedProvider([textResult("done")]),
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  assert.equal(path.resolve(result.workspace).startsWith(path.resolve(os.tmpdir())), true);
  assert.match(path.basename(result.workspace), /^deepforge-bench-fallback-temp-probe-/);
  await fs.rm(result.workspace, { recursive: true, force: true }).catch(() => {});
});

test("passes build env to child and checks", async () => {
  const dir = await tempWorkspace();
  const childOut = path.join(dir, "child-env.txt");
  const cliEntry = path.join(dir, "env-cli.cjs");
  await fs.writeFile(cliEntry, [
    'const fs = require("fs");',
    'fs.writeFileSync(process.env.FAKE_ENV_OUT, String(process.env.DEEPFORGE_TEST_BUILD_ENV));',
    "process.exit(0);",
    ""
  ].join("\n"), "utf8");
  const task: BenchmarkTask = {
    ...probeTask("build-env-probe"),
    acceptanceChecks: [
      { id: "missing-proof", type: "file-exists", role: "proof", description: "never exists", params: { path: "definitely-missing.txt" } },
      {
        id: "build-env-check", type: "command-exits-zero", role: "guard", description: "sees build env",
        params: { command: 'node -e "require(\'fs\').writeFileSync(\'check-env.txt\', String(process.env.DEEPFORGE_TEST_BUILD_ENV))"' }
      }
    ]
  };
  const result = await runBenchmarkTask(task, {
    mode: "subprocess",
    cliEntry,
    env: { DEEPFORGE_TEST_BUILD_ENV: "build-value", FAKE_ENV_OUT: childOut },
    install: false,
    repoRoot: REPO_ROOT,
    log: () => {}
  });
  try {
    assert.equal(await fs.readFile(childOut, "utf8"), "build-value");
    assert.equal(await fs.readFile(path.join(result.workspace, "check-env.txt"), "utf8"), "build-value");
  } finally {
    await fs.rm(result.workspace, { recursive: true, force: true }).catch(() => {});
  }
});

test("computes ADR-013 progress share and false interventions from artifacts", async () => {
  const ws = await tempWorkspace();
  const sid = "adr013";
  await writeSession(ws, sid, [
    msg({ role: "assistant", content: null, tool_calls: [{ id: "c1", name: "read_file", arguments: "{\"path\":\"a.ts\"}" }] }),
    msg({ role: "tool", tool_call_id: "c1", content: "A" }),
    msg({ role: "assistant", content: null, tool_calls: [{ id: "c2", name: "read_file", arguments: "{\"path\":\"a.ts\"}" }] }),
    msg({ role: "tool", tool_call_id: "c2", content: "A" }),
    msg({ role: "assistant", content: null, tool_calls: [{ id: "c3", name: "write_file", arguments: "{\"path\":\"b.ts\"}" }] }),
    msg({ role: "tool", tool_call_id: "c3", content: "ok" })
  ]);
  const events = [
    { v: 1, type: "llm_response", turn: 0, usage: { promptTokens: 80, completionTokens: 20 } },
    { v: 1, type: "llm_response", turn: 1, usage: { promptTokens: 250, completionTokens: 50 } },
    { v: 1, type: "llm_response", turn: 2, usage: { promptTokens: 80, completionTokens: 20 } }
  ];
  await fs.writeFile(path.join(ws, "bench-events.jsonl"), events.map(e => JSON.stringify(e)).join("\n") + "\n", "utf8");
  const dir = path.join(ws, ".deepforge", "sessions");
  const trace = [
    { ts: 1, sessionId: sid, type: "loop.detected", payload: { controllerStrategy: "switch_tool", nextAction: "change" } }
  ];
  await fs.writeFile(path.join(dir, `${sid}.trace.jsonl`), trace.map(e => JSON.stringify(e)).join("\n") + "\n", "utf8");
  const m = await computeMetrics({
    taskId: "adr013", workspace: ws, sessionId: sid,
    finalStatus: "completed", success: true, costUsdKnown: false,
    latencyMs: 1, regression: false
  });
  assert.equal(m.noProgressTokenShare, 250 / 410); // prompt tokens only, reread turn has no TaskState delta
  assert.equal(m.falseInterventions, 1); // intervention at turn 0 has progress in [0, 0+6]
});

test("intervention far from any progress is not false", async () => {
  const ws = await tempWorkspace();
  const sid = "adr014-far";
  await writeSession(ws, sid, [
    msg({ role: "assistant", content: null, tool_calls: [{ id: "c1", name: "read_file", arguments: "{\"path\":\"a.ts\"}" }] }),
    msg({ role: "tool", tool_call_id: "c1", content: "A" }),
    ...Array.from({ length: 14 }, (_, i) => [
      msg({ role: "assistant", content: null, tool_calls: [{ id: `s${i}`, name: "search_text", arguments: `{"query":"same${i}"}` }] }),
      msg({ role: "tool", tool_call_id: `s${i}`, content: `no match ${i}` })
    ]).flat()
  ]);
  await fs.writeFile(path.join(ws, "bench-events.jsonl"), Array.from({ length: 15 }, (_, i) =>
    JSON.stringify({ v: 1, type: "llm_response", turn: i, usage: { promptTokens: 100, completionTokens: 10 } })
  ).join("\n") + "\n", "utf8");
  const dir = path.join(ws, ".deepforge", "sessions");
  await fs.mkdir(dir, { recursive: true });
  await fs.writeFile(path.join(dir, `${sid}.trace.jsonl`), JSON.stringify({
    ts: 1, sessionId: sid, type: "loop.detected",
    payload: { turn: 14, controllerStrategy: "switch_tool", nextAction: "change" }
  }) + "\n", "utf8");
  const m = await computeMetrics({
    taskId: "adr014-far", workspace: ws, sessionId: sid,
    finalStatus: "completed", success: true, costUsdKnown: false,
    latencyMs: 1, regression: false
  });
  assert.equal(m.falseInterventions, 0);
});

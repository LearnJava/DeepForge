import { test as it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { PermissionGate, type PermissionConfig } from "../src/runtime/permissions.js";
import { TaskStateUpdater } from "../src/task/updater.js";
import { TaskStore } from "../src/task/store.js";
import { loadConfig } from "../src/config.js";
import type { PermissionCategory, PermissionPolicy } from "../src/types.js";
import {
  DEFAULT_TEST_TIMEOUT_MS,
  runBaselineTests,
  runTests
} from "../src/quality/test-runner.js";
import type { TestCommand } from "../src/quality/test-discovery.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";
import { createDefaultTools } from "../src/tools/index.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";

const execFileAsync = promisify(execFile);

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

function makeGate(policy: Partial<Record<PermissionCategory, PermissionPolicy>> = {}): PermissionGate {
  const config: PermissionConfig = {
    policies: {
      read: "allow",
      write: "allow",
      execute: "allow",
      destructive: "allow",
      network: "allow",
      ...policy
    },
    toolPolicies: {}
  };
  return new PermissionGate(config);
}

function nodeCommand(script: string): TestCommand[] {
  return [{ framework: "node:test", command: `node ${script}`, cwd: "" }];
}

async function initRepo(): Promise<string> {
  const ws = await tempWorkspace();
  const git = async (...args: string[]): Promise<void> => {
    await execFileAsync("git", args, { cwd: ws, windowsHide: true });
  };
  await git("init", "-q");
  await git("config", "user.email", "test@example.com");
  await git("config", "user.name", "Test");
  await git("config", "core.autocrlf", "false");
  return ws;
}

async function git(ws: string, ...args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, { cwd: ws, windowsHide: true });
  return stdout;
}

async function commitAll(ws: string, message: string): Promise<void> {
  await git(ws, "add", "-A");
  await git(ws, "commit", "-q", "-m", message);
}

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => T): T {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  try {
    return fn();
  } finally {
    for (const [k, v] of prev) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
}

it("runs suite via permission gate", async () => {
  const ws = await tempWorkspace();
  await write(ws, "marker.js", "require('fs').writeFileSync('marker.txt', 'ran');\n");
  const commands = nodeCommand("marker.js");
  const marker = path.join(ws, "marker.txt");

  const denied = await runTests(ws, {
    permissions: makeGate({ execute: "deny" }),
    commands
  });
  assert.equal(denied.length, 1);
  assert.equal(denied[0]!.denied, true);
  assert.equal(denied[0]!.passed, false);
  await assert.rejects(fs.access(marker));

  let asked: { tool: string; category: PermissionCategory } | undefined;
  const refused = await runTests(ws, {
    permissions: makeGate({ execute: "ask" }),
    askUser: async (tool, category) => {
      asked = { tool, category };
      return "deny";
    },
    commands
  });
  assert.deepEqual(asked, { tool: "run_command", category: "execute" });
  assert.equal(refused[0]!.denied, true);
  assert.equal(refused[0]!.passed, false);
  await assert.rejects(fs.access(marker));

  const allowed = await runTests(ws, {
    permissions: makeGate({ execute: "allow" }),
    commands
  });
  assert.equal(allowed[0]!.denied, undefined);
  assert.equal(allowed[0]!.passed, true);
  assert.equal(allowed[0]!.exitCode, 0);
  assert.equal(await fs.readFile(marker, "utf8"), "ran");
});

it("captures exit code and output", async () => {
  const ws = await tempWorkspace();
  await write(ws, "fail.js", "console.log('hello out');\nconsole.error('hello err');\nprocess.exit(3);\n");
  const updater = await TaskStateUpdater.load(new TaskStore(ws), "runner-session");
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const results = await runTests(ws, {
    permissions: makeGate(),
    commands: nodeCommand("fail.js"),
    updater,
    trace: (type, payload) => { events.push({ type, payload }); }
  });

  const result = results[0]!;
  assert.equal(result.exitCode, 3);
  assert.equal(result.timedOut, false);
  assert.equal(result.passed, false);
  assert.match(result.stdout, /hello out/);
  assert.match(result.stderr, /hello err/);
  assert.ok(result.durationMs >= 0);
  assert.ok(result.evidenceId?.startsWith("ev_"));

  const testResults = updater.getState().testResults;
  assert.equal(testResults.length, 1);
  assert.equal(testResults[0]!.result, "fail");
  assert.equal(testResults[0]!.evidenceId, result.evidenceId);
  const evidence = updater.getEvidence().find(e => e.id === result.evidenceId);
  assert.ok(evidence);
  assert.equal(evidence.type, "test");
  assert.equal(evidence.ref, "node fail.js");

  const runEvents = events.filter(e => e.type === "test.run");
  assert.equal(runEvents.length, 1);
  assert.equal(runEvents[0]!.payload.command, "node fail.js");
  assert.equal(runEvents[0]!.payload.exitCode, 3);
  assert.equal(runEvents[0]!.payload.passed, false);
  assert.equal(runEvents[0]!.payload.evidenceId, result.evidenceId);
});

it("respects timeout", async () => {
  const ws = await tempWorkspace();
  await write(ws, "hang.js", "setTimeout(function () {}, 60000);\n");
  const started = Date.now();
  const results = await runTests(ws, {
    permissions: makeGate(),
    commands: nodeCommand("hang.js"),
    timeoutMs: 200
  });
  const result = results[0]!;
  assert.equal(result.timedOut, true);
  assert.equal(result.passed, false);
  assert.match(result.error ?? "", /timed out/);
  assert.ok(Date.now() - started < 10_000);
});

it("baseline run in worktree", async () => {
  const ws = await initRepo();
  await write(ws, "check.js", "console.log('BASELINE_MARK');\n");
  await commitAll(ws, "initial");
  await write(ws, "check.js", "console.log('MODIFIED_MARK');\n");

  const commands = nodeCommand("check.js");
  const current = await runTests(ws, { permissions: makeGate(), commands });
  assert.match(current[0]!.stdout, /MODIFIED_MARK/);
  assert.equal(current[0]!.baseline, undefined);

  const updater = await TaskStateUpdater.load(new TaskStore(ws), "baseline-session");
  const events: Array<{ type: string; payload: Record<string, unknown> }> = [];
  const baseline = await runBaselineTests(ws, {
    permissions: makeGate(),
    commands,
    updater,
    trace: (type, payload) => { events.push({ type, payload }); }
  });
  assert.equal(baseline[0]!.baseline, true);
  assert.equal(baseline[0]!.passed, true);
  assert.match(baseline[0]!.stdout, /BASELINE_MARK/);
  assert.doesNotMatch(baseline[0]!.stdout, /MODIFIED_MARK/);
  assert.ok(baseline[0]!.evidenceId?.startsWith("ev_"));

  const evidence = updater.getEvidence().find(e => e.id === baseline[0]!.evidenceId);
  assert.ok(evidence);
  assert.equal(evidence.ref, "baseline:node check.js");
  assert.match(evidence.summary, /baseline/);
  assert.equal(updater.getState().testResults.length, 0);

  const baselineEvents = events.filter(e => e.type === "test.run");
  assert.equal(baselineEvents.length, 1);
  assert.equal(baselineEvents[0]!.payload.baseline, true);

  const listed = await git(ws, "worktree", "list", "--porcelain");
  const worktrees = listed.split(/\r?\n/).filter(line => line.startsWith("worktree "));
  assert.equal(worktrees.length, 1);
});

it("Agent run_command test emits test.run", async () => {
  const ws = await tempWorkspace();
  await write(ws, "ok.js", "console.log('ok');\n");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "run_command", arguments: JSON.stringify({ command: "node --test ok.js" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createDefaultTools(),
    traceEnabled: true
  });
  const result = await agent.run("run tests", "agent-test-run");
  assert.equal(result.status, "completed");

  const { events } = await readTrace(new SessionStore(ws).sessionPath("agent-test-run", "trace.jsonl"));
  const testRun = events.find(e => e.type === "test.run");
  assert.ok(testRun, "test.run must be emitted from Agent.run()");
  assert.equal(testRun.payload.command, "node --test ok.js");
  assert.equal(testRun.payload.exitCode, 0);
  assert.equal(testRun.payload.passed, true);
  assert.ok(typeof testRun.payload.evidenceId === "string");
});

it("reads timeout from config env", async () => {
  const ws = await tempWorkspace();
  const defaults = withEnv({ DEEPFORGE_QUALITY_TEST_TIMEOUT_MS: undefined }, () => loadConfig(ws));
  assert.equal(defaults.quality.testTimeoutMs, DEFAULT_TEST_TIMEOUT_MS);
  const overridden = withEnv({ DEEPFORGE_QUALITY_TEST_TIMEOUT_MS: "5000" }, () => loadConfig(ws));
  assert.equal(overridden.quality.testTimeoutMs, 5000);
});

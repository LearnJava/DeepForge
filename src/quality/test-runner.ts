import { spawn, execFile, type ChildProcess } from "node:child_process";
import crypto from "node:crypto";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { promisify } from "node:util";
import { PermissionGate } from "../runtime/permissions.js";
import { classifyCommand } from "../tools/command-tools.js";
import { createEvidence } from "../task/store.js";
import type { TraceSink, TaskStateUpdater } from "../task/updater.js";
import type { ApprovalAnswer, PermissionCategory, Tool } from "../types.js";
import { discoverTests, type TestCommand, type TestFramework } from "./test-discovery.js";

const execFileAsync = promisify(execFile);

export const DEFAULT_TEST_TIMEOUT_MS = 120_000;
const MAX_CAPTURE_CHARS = 2 * 1024 * 1024;

export interface TestRunResult {
  command: string;
  framework?: TestFramework;
  cwd: string;
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
  passed: boolean;
  denied?: boolean;
  error?: string;
  baseline?: boolean;
  evidenceId?: string;
}

export interface TestRunnerOptions {
  /** Existing runtime permission gate; every command is decided through it. */
  permissions: PermissionGate;
  /** Mirrors AgentOptions.askUser; required when the gate answers "ask". */
  askUser?: (toolName: string, category: PermissionCategory, description: string, preview?: string) => Promise<ApprovalAnswer>;
  timeoutMs?: number;
  signal?: AbortSignal;
  /** When set, results are appended to TaskState testResults with Evidence. */
  updater?: TaskStateUpdater;
  trace?: TraceSink;
  commands?: TestCommand[];
  changedFiles?: Array<string | { path: string }>;
}

interface CapturedRun {
  exitCode: number | null;
  stdout: string;
  stderr: string;
  durationMs: number;
  timedOut: boolean;
}

/** Same command tool contract as `run_command`, so existing policies apply unchanged. */
const TEST_RUN_TOOL: Tool = {
  category: "execute",
  categoryFor: args => classifyCommand(String((args as { command?: string }).command ?? "")),
  definition: {
    type: "function",
    function: {
      name: "run_command",
      description: "Run a project test command.",
      parameters: {
        type: "object",
        properties: { command: { type: "string" } },
        required: ["command"],
        additionalProperties: false
      }
    }
  },
  execute: async () => ({ ok: false, output: "", error: "test runner tool is not directly executable" })
};

function appendCapped(current: string, chunk: Buffer | string): string {
  if (current.length >= MAX_CAPTURE_CHARS) return current;
  const next = current + String(chunk);
  return next.length > MAX_CAPTURE_CHARS ? `${next.slice(0, MAX_CAPTURE_CHARS)}\n...[truncated]` : next;
}

function killTree(child: ChildProcess): void {
  if (child.killed || child.exitCode !== null) return;
  if (process.platform === "win32" && child.pid) {
    const killer = spawn("taskkill", ["/pid", String(child.pid), "/T", "/F"], { windowsHide: true });
    killer.on("error", () => child.kill());
    return;
  }
  child.kill("SIGKILL");
}

function executeCommand(command: string, cwd: string, timeoutMs: number, signal?: AbortSignal): Promise<CapturedRun> {
  return new Promise(resolve => {
    const isWindows = process.platform === "win32";
    const shell = isWindows ? (process.env.ComSpec ?? "cmd.exe") : "/bin/sh";
    const shellArgs = isWindows ? ["/d", "/s", "/c", command] : ["-c", command];
    const startedAt = Date.now();
    let stdout = "";
    let stderr = "";
    let timedOut = false;
    let settled = false;

    const child = spawn(shell, shellArgs, {
      cwd,
      windowsHide: true,
      env: { ...process.env }
    });

    child.stdout?.on("data", (chunk: Buffer) => { stdout = appendCapped(stdout, chunk); });
    child.stderr?.on("data", (chunk: Buffer) => { stderr = appendCapped(stderr, chunk); });

    const timer = setTimeout(() => {
      timedOut = true;
      killTree(child);
    }, timeoutMs);

    const onAbort = (): void => { killTree(child); };
    signal?.addEventListener("abort", onAbort, { once: true });

    const finish = (exitCode: number | null, spawnError?: Error): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      signal?.removeEventListener("abort", onAbort);
      if (spawnError) stderr = appendCapped(stderr, spawnError.message);
      resolve({
        exitCode: spawnError ? null : exitCode,
        stdout,
        stderr,
        durationMs: Date.now() - startedAt,
        timedOut
      });
    };

    child.once("error", error => finish(null, error));
    child.once("close", code => finish(typeof code === "number" ? code : null));
  });
}

async function authorize(options: TestRunnerOptions, command: string): Promise<{ allowed: true } | { allowed: false; reason: string }> {
  const decision = options.permissions.decide(TEST_RUN_TOOL, { command });
  if (decision === "deny") return { allowed: false, reason: "Denied by permission policy" };
  if (decision === "allow") return { allowed: true };
  if (!options.askUser) return { allowed: false, reason: "Denied: approval required but no approval handler" };
  const category = TEST_RUN_TOOL.categoryFor?.({ command }) ?? "execute";
  const answer = await options.askUser("run_command", category, `Run tests: ${command}`);
  if (answer === "deny") return { allowed: false, reason: "Denied by user" };
  if (answer === "session") options.permissions.grantSession("run_command");
  return { allowed: true };
}

function summarize(result: TestRunResult): string {
  if (result.denied) return `error (not run: ${result.error ?? "denied"})`;
  const status = result.timedOut ? "ERROR timeout" : result.passed ? "pass" : `fail exit=${result.exitCode ?? "null"}`;
  const detail = (result.stderr || result.stdout).trim().replace(/\s+/g, " ").slice(0, 160);
  return `${status} (${result.durationMs}ms)${detail ? `: ${detail}` : ""}`;
}

async function runCommand(
  workspaceDir: string,
  spec: TestCommand,
  options: TestRunnerOptions,
  baseline: boolean
): Promise<TestRunResult> {
  const cwd = spec.cwd ? path.resolve(workspaceDir, spec.cwd) : workspaceDir;
  const timeoutMs = options.timeoutMs ?? DEFAULT_TEST_TIMEOUT_MS;
  const base: TestRunResult = {
    command: spec.command,
    framework: spec.framework,
    cwd: spec.cwd,
    exitCode: null,
    stdout: "",
    stderr: "",
    durationMs: 0,
    timedOut: false,
    passed: false,
    ...(baseline ? { baseline: true } : {})
  };

  const auth = await authorize(options, spec.command);
  if (!auth.allowed) {
    const denied: TestRunResult = { ...base, denied: true, error: auth.reason };
    await emitAndRecord(denied, options);
    return denied;
  }

  if (options.signal?.aborted) {
    const cancelled: TestRunResult = { ...base, error: "aborted before start" };
    await emitAndRecord(cancelled, options);
    return cancelled;
  }

  const captured = await executeCommand(spec.command, cwd, timeoutMs, options.signal);
  const result: TestRunResult = {
    ...base,
    exitCode: captured.exitCode,
    stdout: captured.stdout,
    stderr: captured.stderr,
    durationMs: captured.durationMs,
    timedOut: captured.timedOut,
    passed: !captured.timedOut && captured.exitCode === 0,
    ...(captured.timedOut ? { error: `timed out after ${timeoutMs}ms` } : {})
  };
  await emitAndRecord(result, options);
  return result;
}

async function emitAndRecord(result: TestRunResult, options: TestRunnerOptions): Promise<void> {
  const at = Date.now();
  const summary = summarize(result);
  if (!result.denied && options.updater) {
    if (result.baseline) {
      const evidence = createEvidence({
        type: "test",
        ref: `baseline:${result.command}`,
        summary: `baseline ${summary}`,
        at
      });
      await options.updater.addEvidence(evidence);
      result.evidenceId = evidence.id;
    } else {
      const status = result.timedOut ? "error" : result.passed ? "pass" : "fail";
      await options.updater.addTestResult(result.command, status, summary, at);
      const recorded = options.updater.getState().testResults;
      const evidenceId = recorded[recorded.length - 1]?.evidenceId;
      if (evidenceId) result.evidenceId = evidenceId;
    }
  }
  await options.trace?.("test.run", {
    command: result.command,
    framework: result.framework,
    cwd: result.cwd,
    exitCode: result.exitCode,
    durationMs: result.durationMs,
    timedOut: result.timedOut,
    passed: result.passed,
    denied: result.denied === true,
    baseline: result.baseline === true,
    ...(result.evidenceId ? { evidenceId: result.evidenceId } : {}),
    ...(result.error ? { error: result.error } : {})
  });
}

async function resolveCommands(workspace: string, options: TestRunnerOptions): Promise<TestCommand[]> {
  if (options.commands) return options.commands;
  const discovered = await discoverTests(workspace, {
    ...(options.changedFiles ? { changedFiles: options.changedFiles } : {})
  });
  return discovered.commands;
}

/** Runs discovered (or supplied) test commands in the workspace via the permission gate. */
export async function runTests(workspace: string, options: TestRunnerOptions): Promise<TestRunResult[]> {
  const root = path.resolve(workspace);
  const commands = await resolveCommands(root, options);
  const results: TestRunResult[] = [];
  for (const command of commands) {
    results.push(await runCommand(root, command, options, false));
  }
  return results;
}

async function runGit(cwd: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd,
    timeout: 15_000,
    windowsHide: true,
    maxBuffer: 8 * 1024 * 1024
  });
  return stdout;
}

/**
 * Runs the same commands against a clean worktree at HEAD (the pre-change
 * state when the working tree has uncommitted edits), then removes it.
 */
export async function runBaselineTests(workspace: string, options: TestRunnerOptions): Promise<TestRunResult[]> {
  const root = path.resolve(workspace);
  const commands = await resolveCommands(root, options);
  const worktree = path.join(
    os.tmpdir(),
    `deepforge-baseline-${process.pid}-${crypto.randomBytes(6).toString("hex")}`
  );
  await runGit(root, ["worktree", "add", worktree, "HEAD"]);
  try {
    const results: TestRunResult[] = [];
    for (const command of commands) {
      results.push(await runCommand(worktree, command, options, true));
    }
    return results;
  } finally {
    await runGit(root, ["worktree", "remove", "--force", worktree]).catch(async () => {
      await fs.rm(worktree, { recursive: true, force: true }).catch(() => undefined);
      await runGit(root, ["worktree", "prune"]).catch(() => undefined);
    });
  }
}

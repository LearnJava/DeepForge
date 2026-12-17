import { exec } from "node:child_process";
import { promisify } from "node:util";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import type { BenchmarkTask, AcceptanceCheck } from "./task-schema.js";
import { computeMetrics } from "./metrics.js";
import type { BenchmarkMetrics, CheckResult, TaskRunResult } from "./report.js";
import { Agent, type ProviderLike } from "../runtime/agent.js";
import { SessionStore } from "../storage/session-store.js";
import { PermissionGate } from "../runtime/permissions.js";
import { createDefaultTools } from "../tools/index.js";
import { DeepSeekProvider } from "../provider/deepseek.js";
import { spawnDeepforge } from "../sdk.js";
import type { Budget, PermissionCategory, PermissionPolicy } from "../types.js";

const execAsync = promisify(exec);
const DEFAULT_REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

const MAX_TURNS_BY_DIFFICULTY: Record<BenchmarkTask["difficulty"], number> = {
  small: 12, medium: 20, hard: 40
};

export interface RunnerOptions {
  /** "subprocess" (default, real CLI via spawnDeepforge) or "inprocess" (Agent + injected provider). */
  mode?: "subprocess" | "inprocess";
  /** Mock/real provider for inprocess mode. */
  provider?: ProviderLike;
  /** Extra env for the child process (subprocess mode). */
  env?: Record<string, string>;
  /** Run `npm install` in fixture copies (default true when package.json exists). */
  install?: boolean;
  repoRoot?: string;
  /** Tool-activity count at which kill-resume kills the first process (default 6). */
  killAtToolActivity?: number;
  /** Override the CLI entry for spawnDeepforge (tests inject a fake CLI). */
  cliEntry?: string;
  log?: (msg: string) => void;
}

export interface PreparedWorkspace {
  path: string;
  headCommit: string;
  isFixture: boolean;
}

/**
 * Normalizes a task `repository` spec into a clone URL, or null when the spec
 * is neither a recognized remote form nor resolvable locally.
 * Order: full URLs pass through; known forges get https; bare owner/repo
 * defaults to github.com; anything else → null.
 */
export function resolveCloneUrl(repository: string): string | null {
  if (/^(https?:\/\/|git@|ssh:\/\/)/.test(repository)) return repository;
  const core = repository.trim().replace(/\.git$/, "");
  const segments = core.split("/").filter(s => s.length > 0);
  const host = segments[0] ?? "";
  if (["github.com", "gitlab.com", "bitbucket.org"].includes(host)) {
    return `https://${core}.git`;
  }
  if (segments.length === 2) return `https://github.com/${core}.git`;
  return null;
}

const GIT_TIMEOUT_MS = Number(process.env.BENCH_GIT_TIMEOUT_MS ?? 1_800_000);

async function git(args: string[], cwd: string, env: Record<string, string> = {}): Promise<string> {
  const quoted = args.map(a => (/[\s"']/.test(a) ? `"${a.replace(/"/g, '\\"')}"` : a));
  const { stdout } = await execAsync(`git ${quoted.join(" ")}`, { cwd, env: { ...process.env, ...env }, timeout: GIT_TIMEOUT_MS });
  return stdout.trim();
}

export function fixedWorkspaceEnvKey(taskId: string): string {
  return `BENCH_WS_${taskId.toUpperCase().replace(/[^A-Z0-9]/g, "_")}`;
}

export function resolveFixedWorkspace(taskId: string, env: NodeJS.ProcessEnv = process.env): string | undefined {
  const value = env[fixedWorkspaceEnvKey(taskId)];
  return value && value.trim() ? path.resolve(value) : undefined;
}

/** Resets a caller-provided fixed workspace to the pinned commit without cloning. */
export async function resetFixedWorkspace(dir: string, commit: string): Promise<void> {
  await git(["checkout", "-q", commit], dir);
  await git(["checkout", "-q", "--", "."], dir);
  await git(["clean", "-qfdx"], dir);
}

async function isLocalFixture(task: BenchmarkTask, repoRoot: string): Promise<boolean> {
  return fs.stat(path.resolve(repoRoot, task.repository)).then(s => s.isDirectory()).catch(() => false);
}

/** Prepares an isolated workspace copy: fixture → deterministic git repo; external → clone+checkout. */
export async function prepareWorkspace(task: BenchmarkTask, destDir: string, repoRoot = DEFAULT_REPO_ROOT): Promise<PreparedWorkspace> {
  await fs.mkdir(destDir, { recursive: true });
  // Local fixture path wins; anything else is treated as a remote spec.
  const isFixture = await fs.stat(path.resolve(repoRoot, task.repository)).then(s => s.isDirectory()).catch(() => false);

  if (isFixture) {
    const src = path.join(repoRoot, task.repository);
    await fs.cp(src, destDir, { recursive: true });
    const dates = { GIT_AUTHOR_DATE: "2026-01-01T00:00:00Z", GIT_COMMITTER_DATE: "2026-01-01T00:00:00Z" };
    await git(["init", "-q", "."], destDir);
    await git(["config", "user.name", "DeepForge Bench"], destDir);
    await git(["config", "user.email", "bench@deepforge.local"], destDir);
    await git(["add", "-A"], destDir);
    await git(["commit", "-qm", "fixture baseline"], destDir, dates);
    if (task.startingCommit !== "HEAD") {
      await git(["checkout", "-q", task.startingCommit], destDir);
    }
    const head = await git(["rev-parse", "HEAD"], destDir);
    return { path: destDir, headCommit: head, isFixture };
  }

  // External repository: fetch the pinned commit shallowly, fallback to full clone.
  const url = resolveCloneUrl(task.repository);
  if (!url) throw new Error(`Invalid repository spec: ${task.repository}`);
  await git(["init", "-q", "."], destDir);
  await git(["remote", "add", "origin", url], destDir);
  try {
    await git(["fetch", "-q", "--depth", "1", "origin", task.startingCommit], destDir);
    await git(["checkout", "-q", "FETCH_HEAD"], destDir);
  } catch {
    await git(["fetch", "-q", "--unshallow", "origin"], destDir).catch(() => git(["fetch", "-q", "origin"], destDir));
    await git(["checkout", "-q", task.startingCommit], destDir);
  }
  const head = await git(["rev-parse", "HEAD"], destDir);
  return { path: destDir, headCommit: head, isFixture };
}

export interface ShellResult { code: number; output: string; timedOut: boolean }

export async function runShell(command: string, cwd: string, timeoutMs: number, env?: Record<string, string>): Promise<ShellResult> {
  try {
    const { stdout, stderr } = await execAsync(command, {
      cwd,
      timeout: timeoutMs,
      maxBuffer: 16 * 1024 * 1024,
      env: env ? { ...process.env, ...env } : process.env
    });
    return { code: 0, output: `${stdout}\n${stderr}`, timedOut: false };
  } catch (error) {
    const e = error as { code?: number; killed?: boolean; signal?: string; stdout?: string; stderr?: string; message?: string };
    const timedOut = e.killed === true || /timed out|ETIMEDOUT/i.test(e.message ?? "");
    return {
      code: typeof e.code === "number" ? e.code : 1,
      output: `${e.stdout ?? ""}\n${e.stderr ?? e.message ?? ""}`,
      timedOut
    };
  }
}

function strParam(params: Record<string, unknown>, key: string): string {
  const v = params[key];
  return typeof v === "string" ? v : "";
}

/** Runs one acceptance check inside the workspace copy. Manual checks are skipped (passed=null). */
export async function runAcceptanceCheck(check: AcceptanceCheck, ws: string, repoRoot = DEFAULT_REPO_ROOT, timeoutMs = 300_000, injectedFiles?: string[], env?: Record<string, string>): Promise<CheckResult> {
  const base = { id: check.id, type: check.type };
  const done = (passed: boolean | null, detail?: string): CheckResult =>
    ({ ...base, passed, ...(detail ? { detail } : {}) });
  // Per-check timeout override via params.timeoutMs.
  const paramTimeout = check.params.timeoutMs;
  const effectiveTimeout = typeof paramTimeout === "number" && paramTimeout > 0 ? paramTimeout : timeoutMs;
  // Verify files are scoped to THIS check: injected before it runs and removed
  // right after, so sibling checks (e.g. `go test ./...` guards) never see them.
  const localInjected: string[] = [];
  try {
    // Verify-file injection (idempotent) before any automated check type.
    const inject = check.params.injectFiles;
    if (check.type !== "manual" && Array.isArray(inject)) {
      for (const item of inject as { from?: string; to?: string }[]) {
        if (item.from && item.to) {
          await fs.mkdir(path.join(ws, path.dirname(item.to)), { recursive: true });
          await fs.copyFile(path.join(repoRoot, item.from), path.join(ws, item.to));
          localInjected.push(item.to);
          injectedFiles?.push(item.to);
        }
      }
    }
    switch (check.type) {
      case "manual":
        return done(null, strParam(check.params, "note") || check.description);
      case "file-exists": {
        const p = strParam(check.params, "path");
        const ok = p !== "" && await fs.stat(path.join(ws, p)).then(s => s.isFile()).catch(() => false);
        return done(ok, ok ? undefined : `missing: ${p}`);
      }
      case "file-contains": {
        const p = strParam(check.params, "path");
        const needle = strParam(check.params, "contains");
        const content = await fs.readFile(path.join(ws, p), "utf8").catch(() => null);
        const ok = content !== null && content.includes(needle);
        return done(ok, ok ? undefined : `${p} does not contain ${JSON.stringify(needle)}`);
      }
      case "test-passes":
      case "command-exits-zero": {
        const command = strParam(check.params, "command");
        const res = await runShell(command, ws, effectiveTimeout, env);
        const tail = res.output.trim().split("\n").slice(-15).join("\n");
        if (res.timedOut) return done(false, `TIMEOUT after ${effectiveTimeout}ms\n${tail}`);
        return done(res.code === 0, res.code === 0 ? undefined : `exit ${res.code}\n${tail}`);
      }
      case "diff-contains": {
        const pattern = strParam(check.params, "pattern");
        const diff = await runShell("git diff HEAD", ws, 60_000, env);
        const ok = new RegExp(pattern).test(diff.output);
        return done(ok, ok ? undefined : `git diff HEAD lacks /${pattern}/`);
      }
      default:
        return done(false, `unknown check type: ${check.type}`);
    }
  } catch (error) {
    return done(false, error instanceof Error ? error.message : String(error));
  } finally {
    for (const rel of localInjected) {
      await fs.rm(path.join(ws, rel), { force: true }).catch(() => {});
    }
  }
}

async function countLines(file: string): Promise<number> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return raw.split("\n").filter(l => l.trim()).length;
  } catch { return 0; }
}

async function readEventLog(file: string): Promise<Record<string, unknown>[]> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return raw.split("\n").filter(l => l.trim()).map(l => { try { return JSON.parse(l) as Record<string, unknown>; } catch { return {}; } });
  } catch { return []; }
}

function finalStatusFromEventLog(events: Record<string, unknown>[]): string | null {
  for (let i = events.length - 1; i >= 0; i--) {
    const e = events[i]!;
    if (e.type === "session_finished") return String((e as { status?: string }).status ?? "") || null;
    if (typeof e.type === "string" && e.type.startsWith("task_")) return e.type.slice(5);
  }
  return null;
}

function sleep(ms: number): Promise<void> { return new Promise(r => setTimeout(r, ms)); }

async function runBenchmarkTaskInner(task: BenchmarkTask, options: RunnerOptions = {}): Promise<TaskRunResult> {
  const repoRoot = options.repoRoot ?? DEFAULT_REPO_ROOT;
  const mode = options.mode ?? "subprocess";
  const log = options.log ?? (() => {});
  const started = Date.now();
  const errors: string[] = [];

  const fixture = await isLocalFixture(task, repoRoot);
  const fixedWs = !fixture ? resolveFixedWorkspace(task.id, { ...process.env, ...options.env }) : undefined;
  let ws: string;
  let prepared: PreparedWorkspace;
  if (fixedWs) {
    if (!(await fs.stat(fixedWs).then(s => s.isDirectory()).catch(() => false))) {
      throw new Error(`Fixed workspace not found for ${task.id}: ${fixedWs}`);
    }
    await resetFixedWorkspace(fixedWs, task.startingCommit);
    ws = fixedWs;
    prepared = { path: fixedWs, headCommit: await git(["rev-parse", "HEAD"], fixedWs), isFixture: false };
  } else {
    ws = await fs.mkdtemp(path.join(os.tmpdir(), `deepforge-bench-${task.id}-`));
    prepared = await prepareWorkspace(task, ws, repoRoot);
  }
  log(`[bench] workspace ready: ${prepared.path} @ ${prepared.headCommit.slice(0, 8)}`);

  if (prepared.isFixture && (options.install ?? true) && await fs.stat(path.join(ws, "package.json")).then(() => true).catch(() => false)) {
    log("[bench] npm install in fixture copy...");
    const inst = await runShell("npm install --no-audit --no-fund", ws, 300_000, options.env);
    if (inst.code !== 0) errors.push(`npm install failed: ${inst.output.slice(-300)}`);
  }

  const sessionId = `bench-${task.id}-${Date.now().toString(36)}`;
  const transcriptPath = path.join(ws, ".deepforge", "sessions", `${sessionId}.jsonl`);
  const eventLogPath = path.join(ws, "bench-events.jsonl");

  // Pre-run checks (with verify-file injection), then cleanup so injected
  // files are invisible to the agent.
  const preChecks: CheckResult[] = [];
  const injectedFiles: string[] = [];
  for (const check of task.acceptanceChecks) {
    preChecks.push(await runAcceptanceCheck(check, ws, repoRoot, 300_000, injectedFiles, options.env));
  }
  for (const rel of injectedFiles) {
    await fs.rm(path.join(ws, rel), { force: true });
  }

  // Roles: proof gates success; guard only feeds regression. Manual proofs are
  // flagged via pendingManual and never count toward automated success.
  const isManual = (c: AcceptanceCheck) => c.type === "manual";
  const proofIdx = task.acceptanceChecks
    .map((c, i) => ({ c, i }))
    .filter(x => x.c.role === "proof" && !isManual(x.c))
    .map(x => x.i);
  const pendingManual = task.acceptanceChecks.some(c => c.role === "proof" && isManual(c));

  // Vacuous-task invariant: with ≥1 automated proof, at least one must fail
  // pre-run — otherwise the task proves nothing. Manual-gated tasks (no
  // automated proof) skip this check.
  let invalidTask = false;
  if (proofIdx.length > 0 && proofIdx.every(i => preChecks[i]!.passed === true)) {
    invalidTask = true;
    errors.push("vacuous task: all proof checks pass pre-run");
  }

  let finalStatus: string | null = null;
  let killBoundaryLines: number | undefined;
  let killAtToolActivityActual: number | undefined;
  let killFailed = false;
  let stdoutText = "";
  let diffPath: string | undefined;

  const maxTurns = MAX_TURNS_BY_DIFFICULTY[task.difficulty];
  const costUsdKnown = Boolean(process.env.DEEPFORGE_PRICE_SCHEDULE || options.env?.DEEPFORGE_PRICE_SCHEDULE);

  if (!invalidTask) try {
    if (mode === "inprocess") {
      if (!options.provider) throw new Error("inprocess mode requires options.provider");
      const store = new SessionStore(ws);
      const policies: Record<PermissionCategory, PermissionPolicy> = {
        read: "allow", write: "allow", execute: "allow",
        destructive: "deny", network: prepared.isFixture ? "deny" : "allow"
      };
      const budget: Budget = {
        ...(task.maxTokens !== undefined ? { maxTotalTokens: task.maxTokens } : {}),
        ...(task.maxRequests !== undefined ? { maxRequests: task.maxRequests } : {}),
        ...(task.maxCostUsd !== undefined ? { maxCostUsd: task.maxCostUsd } : {})
      };
      const agent = new Agent(options.provider, store, createDefaultTools(), {
        model: process.env.DEESEEK_MODEL || "mock-model",
        maxTurns,
        maxOutputTokens: 8192,
        maxToolCallsPerTurn: 8,
        maxToolOutputChars: 20_000,
        maxFileBytes: 200_000,
        maxCommandSeconds: task.difficulty === "hard" ? 1800 : 120,
        loopRepeatLimit: 3,
        maxHistoryChars: 400_000,
        workspace: ws,
        budget,
        permissions: new PermissionGate({ policies, toolPolicies: {} }),
        askUser: async () => "deny"
      });
      const result = await agent.run(task.prompt, sessionId, false);
      finalStatus = result.status;
    } else {
      // subprocess mode via spawnDeepforge SDK.
      const env: Record<string, string> = {
        DEEPFORGE_WORKSPACE: ws,
        DEEPFORGE_EVENT_LOG: eventLogPath,
        DEEPFORGE_PERMISSION_READ: "allow",
        DEEPFORGE_PERMISSION_WRITE: "allow",
        DEEPFORGE_PERMISSION_EXECUTE: "allow",
        DEEPFORGE_PERMISSION_DESTRUCTIVE: "deny",
        DEEPFORGE_PERMISSION_NETWORK: prepared.isFixture ? "deny" : "allow",
        DEEPFORGE_MAX_TURNS: String(maxTurns),
        DEEPFORGE_TASK_DIFFICULTY: task.difficulty,
        DEEPFORGE_MAX_COMMAND_SECONDS: task.difficulty === "hard" ? "1800" : "120",
        // Neutralize inherited budgets when the task does not set them.
        DEEPFORGE_BUDGET_TOKENS: task.maxTokens !== undefined ? String(task.maxTokens) : "999999999",
        DEEPFORGE_BUDGET_USD: task.maxCostUsd !== undefined ? String(task.maxCostUsd) : "999999",
        ...(options.env ?? {})
      };
      const spawnOpts = {
        task: task.prompt,
        sessionId,
        env,
        ...(options.cliEntry ? { cliEntry: options.cliEntry } : {}),
        // cwd must be repoRoot: under tsx the CLI entry is src/cli.ts and
        // `--import tsx` resolves from the child's cwd (same pattern as
        // tests/process/process.test.ts). The agent's workspace is set via
        // DEEPFORGE_WORKSPACE, not cwd.
        cwd: repoRoot
      };

      const proc = spawnDeepforge(spawnOpts);
      log(`[bench] spawned pid=${proc.pid} session=${sessionId}`);
      // Attach the exit listener immediately: in kill-resume the process may
      // exit between proc.kill() and a later proc.wait() call, and a missed
      // "exit" event would hang the run forever.
      const firstWait = proc.wait();
      firstWait.catch(() => {});
      proc.stdout?.on("data", d => { stdoutText += String(d); });
      proc.stderr?.on("data", d => { stdoutText += String(d); });

      const timeout = setTimeout(() => { void proc.stop(5_000); }, task.timeoutMs);

      if (task.scenario === "kill-resume") {
        const killAt = options.killAtToolActivity ?? 6;
        // Wait until the event log shows killAt tool_activity events.
        let killed = false;
        const deadline = Date.now() + task.timeoutMs;
        while (!killed && Date.now() < deadline) {
          const events = await readEventLog(eventLogPath);
          const toolActivity = events.filter(e => e.type === "tool_activity").length;
          if (toolActivity >= killAt) {
            killBoundaryLines = await countLines(transcriptPath);
            killAtToolActivityActual = toolActivity;
            log(`[bench] kill-resume: ${toolActivity} tool events, killing pid=${proc.pid} at transcript line ${killBoundaryLines}`);
            proc.kill();
            killed = true;
          } else {
            await sleep(200);
          }
        }
        if (!killed) {
          killFailed = true;
          errors.push("kill-resume: kill threshold never reached");
        }
        await firstWait;
        // Dead-PID lock grace, then resume the same session.
        await sleep(2500);
        log("[bench] resuming session after kill...");
        const { task: _task, ...resumeOpts } = spawnOpts;
        const resumeProc = spawnDeepforge({ ...resumeOpts, command: "resume" });
        const resumeWait = resumeProc.wait();
        resumeWait.catch(() => {});
        resumeProc.stdout?.on("data", d => { stdoutText += String(d); });
        resumeProc.stderr?.on("data", d => { stdoutText += String(d); });
        await resumeWait;
      } else {
        await firstWait;
      }
      clearTimeout(timeout);

      const events = await readEventLog(eventLogPath);
      finalStatus = finalStatusFromEventLog(events);
      if (!finalStatus) {
        const m = stdoutText.match(/\[(completed|failed|cancelled|budget_exceeded|max_turns_reached)\]/);
        finalStatus = m?.[1] ?? null;
      }
    }
  } catch (error) {
    errors.push(error instanceof Error ? error.message : String(error));
  }

  // Agent-activity invariant: no transcript or zero completed provider
  // requests means the agent never really ran — the run is an error, and
  // acceptance checks cannot serve as proof of success.
  const statePath = path.join(ws, ".deepforge", "sessions", `${sessionId}.state.json`);
  const transcriptExists = await fs.stat(transcriptPath).then(() => true).catch(() => false);
  let providerRequests = 0;
  try {
    const st = JSON.parse(await fs.readFile(statePath, "utf8")) as { totals?: { requests?: number } };
    providerRequests = st.totals?.requests ?? 0;
  } catch { /* no state file */ }
  let noActivity: string | null = null;
  if (!transcriptExists) noActivity = "session transcript missing";
  else if (providerRequests === 0) noActivity = "zero provider requests";
  if (noActivity) {
    errors.push(`no agent activity: ${noActivity}`);
    if (stdoutText.trim()) errors.push(`child output tail: ${stdoutText.trim().slice(-800)}`);
  }

  // Patch/diff snapshot BEFORE post-run injection, so verify files injected
  // by checks never appear in the agent's diff.
  if (!invalidTask) {
    // Stage everything (harness artifacts excluded), snapshot the patch, then
    // unstage — `git diff --exit-code`-style checks must keep working against
    // a clean index afterwards.
    const diffRes = await runShell(
      "git add -A -- . \":(exclude)node_modules\" \":(exclude).deepforge\" \":(exclude)bench-events.jsonl\" \":(exclude)bench-diff.patch\" && git diff --cached HEAD & git reset -q",
      ws, 120_000, options.env);
    diffPath = path.join(ws, "bench-diff.patch");
    await fs.writeFile(diffPath, diffRes.output, "utf8").catch(() => {});
  }

  // Post-run checks (injection is idempotent; files were cleaned pre-agent).
  const postChecks: CheckResult[] = [];
  if (!invalidTask) {
    for (const check of task.acceptanceChecks) {
      postChecks.push(await runAcceptanceCheck(check, ws, repoRoot, 300_000, undefined, options.env));
    }
  }

  const proofPost = proofIdx.map(i => postChecks[i]).filter((c): c is CheckResult => c !== undefined);
  const success = !invalidTask && !noActivity && !killFailed
    && proofPost.length > 0
    && proofPost.every(c => c.passed === true);
  const regression = postChecks.some(c => {
    const pre = preChecks.find(p => p.id === c.id);
    return pre?.passed === true && c.passed === false;
  });

  const status = invalidTask ? "invalid_task" : (noActivity || killFailed) ? "error" : (finalStatus ?? "error");

  const metrics: BenchmarkMetrics = await computeMetrics({
    taskId: task.id,
    workspace: ws,
    sessionId,
    finalStatus,
    success,
    costUsdKnown,
    ...(killBoundaryLines !== undefined ? { killBoundaryLines } : {}),
    latencyMs: Date.now() - started,
    regression,
    errors
  });

  return {
    taskId: task.id,
    difficulty: task.difficulty,
    ...(task.scenario ? { scenario: task.scenario } : {}),
    status,
    success,
    ...(pendingManual ? { pendingManual: true } : {}),
    ...(diffPath ? { diffPath } : {}),
    metrics,
    preChecks,
    postChecks,
    sessionId,
    workspace: ws,
    wallClockMs: Date.now() - started,
    ...(killBoundaryLines !== undefined ? { killBoundaryLines } : {}),
    ...(killAtToolActivityActual !== undefined ? { killAtToolActivityActual } : {}),
    ...(errors.length ? { error: errors.join("; ") } : {})
  };
}

/** Builds an error TaskRunResult for failures outside the per-task flow
 * (e.g. workspace preparation). Never throws. */
export async function taskErrorResult(task: BenchmarkTask, message: string, started = Date.now()): Promise<TaskRunResult> {
  const metrics = await computeMetrics({
    taskId: task.id,
    workspace: "",
    sessionId: "",
    finalStatus: null,
    success: false,
    costUsdKnown: false,
    latencyMs: Date.now() - started,
    regression: false,
    errors: [message]
  });
  return {
    taskId: task.id,
    difficulty: task.difficulty,
    ...(task.scenario ? { scenario: task.scenario } : {}),
    status: "error",
    success: false,
    metrics,
    preChecks: [],
    postChecks: [],
    sessionId: "",
    workspace: "",
    wallClockMs: Date.now() - started,
    error: message
  };
}

/** Runs one benchmark task; any failure (incl. workspace prep) yields an
 * error result instead of throwing, so a suite always produces a report. */
export async function runBenchmarkTask(task: BenchmarkTask, options: RunnerOptions = {}): Promise<TaskRunResult> {
  const started = Date.now();
  const log = options.log ?? (() => {});
  try {
    return await runBenchmarkTaskInner(task, options);
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    log(`[bench] task ${task.id} failed: ${message}`);
    return taskErrorResult(task, message, started);
  }
}

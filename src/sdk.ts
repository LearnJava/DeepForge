import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

/**
 * Process control interface for AgentForge (and other supervisors).
 *
 * DeepForge stays a standalone process: one spawn = one agent session.
 * Parameters are passed via environment variables (see docs/PROCESS_CONTROL.md),
 * never via CLI arguments, so secrets stay out of process listings.
 *
 * No shell is used; the child is `node <cli-entry> [args]`.
 */

export type DeepforgeCommand = "run" | "resume";

export interface SpawnDeepforgeOptions {
  /** Task text. Required for "run"; optional extra instruction for "resume". */
  task?: string;
  /** Session to continue. For "run" also selects/creates the session id. */
  sessionId?: string;
  /** "run" (default) starts/resumes via --session semantics; "resume" requires sessionId. */
  command?: DeepforgeCommand;
  /** Additional environment variables merged over process.env. */
  env?: Record<string, string>;
  /** Working directory for the child (its config/workspace root). */
  cwd?: string;
  /** Override the CLI entry (tests). Default: dist/cli.js or src/cli.ts via tsx. */
  cliEntry?: string;
  /** Extra CLI args appended after the command. */
  args?: string[];
}

export interface DeepforgeExit {
  code: number | null;
  signal: NodeJS.Signals | null;
}

export interface DeepforgeProcess {
  readonly pid: number | undefined;
  readonly stdout: NodeJS.ReadableStream | null;
  readonly stderr: NodeJS.ReadableStream | null;
  /** Resolves when the process exits. Never rejects on non-zero exit. */
  wait(): Promise<DeepforgeExit>;
  /**
   * Graceful stop: SIGINT on POSIX (DeepForge saves state and exits),
   * SIGTERM elsewhere (immediate terminate on Windows). Escalates to SIGKILL
   * after `graceMs` if the process is still alive.
   */
  stop(graceMs?: number): Promise<DeepforgeExit>;
  /** Immediate kill (SIGKILL / TerminateProcess). State may be lost mid-turn. */
  kill(): void;
  readonly child: ChildProcess;
}

/** Env vars owned by the headless contract — stripped from inherited env so a
 *  parent's own DeepForge run cannot leak into the child. */
const CONTROL_ENV = [
  "DEEPFORGE_TASK",
  "DEEPFORGE_SESSION_ID",
  "DEEPFORGE_COMMAND",
  "DEEPFORGE_YES",
  "DEEPFORGE_EVENT_LOG"
];

function resolveCliEntry(override?: string): { entry: string; args: string[] } {
  if (override) return { entry: override, args: [] };
  const here = path.dirname(fileURLToPath(import.meta.url));
  const js = path.join(here, "cli.js");
  const ts = path.join(here, "cli.ts");
  if (fs.existsSync(js)) return { entry: js, args: [] };
  if (fs.existsSync(ts)) return { entry: ts, args: ["--import", "tsx"] };
  throw new Error("DeepForge CLI entry not found (expected dist/cli.js or src/cli.ts).");
}

export function spawnDeepforge(options: SpawnDeepforgeOptions): DeepforgeProcess {
  const command = options.command ?? "run";
  const sessionId = options.sessionId;

  const env: Record<string, string> = {};
  for (const [k, v] of Object.entries(process.env)) {
    if (v !== undefined && !CONTROL_ENV.includes(k)) env[k] = v;
  }
  Object.assign(env, options.env ?? {});
  if (options.task !== undefined) env.DEEPFORGE_TASK = options.task;
  if (sessionId !== undefined) env.DEEPFORGE_SESSION_ID = sessionId;
  env.DEEPFORGE_COMMAND = command;
  if (command === "resume" && !sessionId) {
    throw new Error('spawnDeepforge: sessionId is required for command "resume".');
  }

  const { entry, args: entryArgs } = resolveCliEntry(options.cliEntry);
  const cliArgs = [...entryArgs, entry];
  if (command === "resume") {
    cliArgs.push("resume", sessionId!, ...(options.task ? [options.task] : []));
  } else {
    cliArgs.push("run");
    if (sessionId) cliArgs.push("--session", sessionId);
    if (options.task) cliArgs.push(options.task);
    if (options.args) cliArgs.push(...options.args);
  }

  const child = spawn(process.execPath, cliArgs, {
    env,
    cwd: options.cwd,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });

  let waitPromise: Promise<DeepforgeExit> | undefined;
  const wait = (): Promise<DeepforgeExit> => {
    waitPromise ??= new Promise<DeepforgeExit>((resolve, reject) => {
      child.once("error", reject);
      child.once("exit", (code, signal) => resolve({ code, signal }));
    });
    return waitPromise;
  };

  const stop = async (graceMs = 10_000): Promise<DeepforgeExit> => {
    if (child.exitCode !== null || child.signalCode !== null) return wait();
    // SIGINT lets DeepForge finish the current step, persist state, release
    // the session lock, and exit 130. On Windows child.kill("SIGINT") is not
    // delivered to console-less processes; SIGTERM terminates immediately —
    // session events are already appended per message, so resume still works.
    child.kill(process.platform === "win32" ? "SIGTERM" : "SIGINT");
    const exited = await Promise.race([
      wait().then(() => true),
      new Promise<false>(resolve => setTimeout(() => resolve(false), graceMs))
    ]);
    if (!exited) {
      child.kill("SIGKILL");
      return wait();
    }
    return wait();
  };

  return {
    get pid() { return child.pid; },
    get stdout() { return child.stdout; },
    get stderr() { return child.stderr; },
    wait,
    stop,
    kill() { child.kill("SIGKILL"); },
    child
  };
}

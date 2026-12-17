#!/usr/bin/env tsx
import "dotenv/config";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { loadAllTasks, type BenchmarkTask } from "../src/benchmark/task-schema.js";
import { resolveFixedWorkspace, resetFixedWorkspace, runBenchmarkTask, taskErrorResult, type RunnerOptions } from "../src/benchmark/runner.js";
import { buildReport, writeReport } from "../src/benchmark/report.js";
import type { TaskRunResult } from "../src/benchmark/report.js";
import { acquireBenchmarkLock } from "../src/benchmark/run-lock.js";

/**
 * Benchmark CLI (plan 0.3):
 *   npm run benchmark -- --tasks small-01,medium-02
 *   npm run benchmark -- --all
 *   npm run benchmark -- --tasks small-01 --tag baseline-a
 *   npm run benchmark -- --tasks small-01 --inprocess   (mock provider, tests only)
 *
 * Default mode is subprocess (real `deepforge run` via spawnDeepforge) and
 * requires DEEPSEEK_API_KEY. Live runs are manual — CI tests never call this.
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TASKS_DIR = path.join(REPO_ROOT, "benchmarks", "tasks");
const RESULTS_DIR = path.join(REPO_ROOT, "benchmarks", "results");

function parseArgs(argv: string[]): { tasks?: string[]; all: boolean; tag: string; inprocess: boolean; progress: boolean; controller: boolean } {
  const out = { tasks: undefined as string[] | undefined, all: false, tag: "run", inprocess: false, progress: true, controller: true };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--all") out.all = true;
    else if (a === "--tasks") out.tasks = (argv[++i] ?? "").split(",").map(s => s.trim()).filter(Boolean);
    else if (a === "--tag") out.tag = argv[++i] ?? out.tag;
    else if (a === "--inprocess") out.inprocess = true;
    else if (a === "--progress") out.progress = (argv[++i] ?? "on") !== "off";
    else if (a === "--controller") out.controller = (argv[++i] ?? "on") !== "off";
    else if (a === "--help" || a === "-h") {
      console.log("Usage: benchmark --tasks id1,id2 | --all [--tag label] [--inprocess] [--progress on|off] [--controller on|off]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

async function selectTasks(args: ReturnType<typeof parseArgs>): Promise<BenchmarkTask[]> {
  if (args.all) return loadAllTasks(TASKS_DIR);
  if (args.tasks?.length) {
    const all = await loadAllTasks(TASKS_DIR);
    const byId = new Map(all.map(t => [t.id, t]));
    return args.tasks.map(id => {
      const t = byId.get(id);
      if (!t) throw new Error(`Unknown benchmark task: ${id}`);
      return t;
    });
  }
  throw new Error("Specify --tasks id1,id2 or --all");
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  const tasks = await selectTasks(args);
  const lock = acquireBenchmarkLock(REPO_ROOT, args.tag);
  const release = () => lock.release();
  process.once("exit", release);
  process.once("SIGINT", () => { release(); process.exit(130); });
  process.once("SIGTERM", () => { release(); process.exit(143); });
  try {
    await runBenchmark(args, tasks);
  } finally {
    release();
  }
}

async function runBenchmark(args: ReturnType<typeof parseArgs>, tasks: BenchmarkTask[]): Promise<void> {
  console.log(`Benchmark: ${tasks.length} task(s), tag=${args.tag}, mode=${args.inprocess ? "inprocess" : "subprocess"}`);

  const results: TaskRunResult[] = [];
  await fs.mkdir(RESULTS_DIR, { recursive: true });
  for (const task of tasks) {
    console.log(`\n=== ${task.id} (${task.difficulty}) ===`);
    const started = Date.now();
    let result: TaskRunResult;
    try {
      result = await runBenchmarkTask(task, {
        mode: args.inprocess ? "inprocess" : "subprocess",
        repoRoot: REPO_ROOT,
        ...(!args.progress || !args.controller ? {
          env: {
            ...(!args.progress ? { DEEPFORGE_PROGRESS_ENABLED: "false" } : {}),
            ...(!args.controller ? { DEEPFORGE_PROGRESS_CONTROLLER_ENABLED: "false" } : {})
          }
        } : {}),
        log: msg => console.log(`  ${msg}`)
      } satisfies RunnerOptions);
    } catch (error) {
      // Defensive: runBenchmarkTask already converts failures to error
      // results; this keeps the suite alive even if that contract breaks.
      const message = error instanceof Error ? error.message : String(error);
      console.log(`  -> ERROR ${message}`);
      result = await taskErrorResult(task, message, started);
    }
    results.push(result);
    console.log(`  -> ${result.metrics.success ? "PASS" : "FAIL"} success=${result.success} tokens=${result.metrics.tokens.in}/${result.metrics.tokens.out} tools=${result.metrics.toolCalls} falseCompletion=${result.metrics.falseCompletion}`);
    for (const c of result.postChecks.filter(c => c.passed === false)) {
      console.log(`  ✗ ${c.id}: ${(c.detail ?? "").split("\n")[0]}`);
    }
    // Persist evidence artifacts next to the report: agent patch for every
    // task; transcript, trace and bench-events for audit/metrics (ADR-013).
    if (result.diffPath) {
      await fs.copyFile(result.diffPath, path.join(RESULTS_DIR, `${task.id}.patch`)).catch(() => {});
    }
    if (result.sessionId && result.workspace) {
      const sessions = path.join(result.workspace, ".deepforge", "sessions");
      await fs.copyFile(path.join(sessions, `${result.sessionId}.jsonl`), path.join(RESULTS_DIR, `${task.id}.transcript.jsonl`)).catch(() => {});
      await fs.copyFile(path.join(sessions, `${result.sessionId}.trace.jsonl`), path.join(RESULTS_DIR, `${task.id}.trace.jsonl`)).catch(() => {});
      await fs.copyFile(path.join(result.workspace, "bench-events.jsonl"), path.join(RESULTS_DIR, `${task.id}.bench-events.jsonl`)).catch(() => {});
    }
    // External hard tasks build large target dirs; free the temp workspace before the next task.
    // A caller-provided fixed workspace is kept: only its git state is reset.
    if (result.workspace) {
      const fixed = resolveFixedWorkspace(task.id);
      if (fixed && path.resolve(fixed) === path.resolve(result.workspace)) {
        await resetFixedWorkspace(result.workspace, task.startingCommit).catch(() => {});
      } else {
        await fs.rm(result.workspace, { recursive: true, force: true }).catch(() => {});
      }
    }
  }

  const report = buildReport(args.tag, results);
  const { jsonPath, mdPath } = await writeReport(report, RESULTS_DIR);
  console.log(`\nReport: ${jsonPath}\n        ${mdPath}`);
  const failed = results.filter(r => !r.metrics.success).length;
  process.exitCode = failed === 0 ? 0 : 1;
}

main().catch(error => {
  console.error(`benchmark error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
});

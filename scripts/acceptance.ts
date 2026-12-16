#!/usr/bin/env tsx
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { runAcceptance, writeAcceptanceReport, type GatesConfig, type TraceEventLike } from "../src/benchmark/acceptance.js";
import type { BenchmarkReport, TaskRunResult } from "../src/benchmark/report.js";

/**
 * Stage Review acceptance CLI (plan 0.5, protocol docs/ACCEPTANCE.md):
 *   npm run acceptance -- --stage 3 [--candidate <paths>] [--baseline <paths>]
 *     [--traces <paths>] [--probes <json>] [--gates <json>] [--out <REPORT.md>]
 *
 * Reads gates.json + candidate/baseline run reports + trace JSONL + probe
 * outcomes and writes benchmarks/reviews/stage-N/REPORT.md. Exit 0 = PASS.
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DEFAULT_GATES = path.join(REPO_ROOT, "benchmarks", "gates.json");
const BASELINES_DIR = path.join(REPO_ROOT, "benchmarks", "baselines");
const REVIEWS_DIR = path.join(REPO_ROOT, "benchmarks", "reviews");

interface CliArgs {
  stage?: string;
  candidate?: string[];
  baseline?: string[];
  traces?: string[];
  probes?: string;
  gates: string;
  out?: string;
}

function parseArgs(argv: string[]): CliArgs {
  const out: CliArgs = { gates: DEFAULT_GATES };
  const push = (cur: string[] | undefined, val: string) => [...(cur ?? []), ...val.split(",").map(s => s.trim()).filter(Boolean)];
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    const next = () => argv[++i] ?? "";
    if (a === "--stage") out.stage = next();
    else if (a === "--candidate") out.candidate = push(out.candidate, next());
    else if (a === "--baseline") out.baseline = push(out.baseline, next());
    else if (a === "--traces") out.traces = push(out.traces, next());
    else if (a === "--probes") out.probes = next();
    else if (a === "--gates") out.gates = path.resolve(next());
    else if (a === "--out") out.out = path.resolve(next());
    else if (a === "--help" || a === "-h") {
      console.log("Usage: acceptance --stage N [--candidate paths] [--baseline paths] [--traces paths] [--probes json] [--gates json] [--out REPORT.md]");
      process.exit(0);
    } else {
      console.error(`Unknown argument: ${a}`);
      process.exit(2);
    }
  }
  return out;
}

async function isDir(p: string): Promise<boolean> {
  return fs.stat(p).then(s => s.isDirectory()).catch(() => false);
}

function isReport(v: unknown): v is BenchmarkReport {
  return typeof v === "object" && v !== null && Array.isArray((v as { results?: unknown }).results);
}

function isTaskResult(v: unknown): v is TaskRunResult {
  return typeof v === "object" && v !== null && typeof (v as { taskId?: unknown }).taskId === "string"
    && typeof (v as { metrics?: unknown }).metrics === "object" && (v as { metrics?: unknown }).metrics !== null;
}

async function readJson(file: string): Promise<unknown> {
  return JSON.parse(await fs.readFile(file, "utf8"));
}

/** Reads one file (report or single task result) or one run directory into a BenchmarkReport. */
async function loadSingleRun(target: string): Promise<BenchmarkReport> {
  const stat = await fs.stat(target);
  if (stat.isFile()) {
    const data = await readJson(target);
    if (isReport(data)) return data;
    if (isTaskResult(data)) return { tag: path.basename(target), date: "", node: process.version, results: [data] };
    throw new Error(`Not a benchmark report/result: ${target}`);
  }
  const reportFile = path.join(target, "report.json");
  if (await fs.stat(reportFile).then(s => s.isFile()).catch(() => false)) {
    return loadSingleRun(reportFile);
  }
  const entries = (await fs.readdir(target)).filter(f => f.endsWith(".json")).sort();
  if (entries.length === 0) throw new Error(`No benchmark JSON in run directory: ${target}`);
  const results: TaskRunResult[] = [];
  for (const entry of entries) {
    const data = await readJson(path.join(target, entry));
    if (isReport(data)) return data;
    if (isTaskResult(data)) results.push(data);
  }
  return { tag: path.basename(target), date: "", node: process.version, results };
}

/** Expands a path into one or more runs: files/dirs with report.json are one run; a parent of run-* dirs expands. */
async function loadRuns(targets: string[]): Promise<BenchmarkReport[]> {
  const runs: BenchmarkReport[] = [];
  for (const raw of targets) {
    const target = path.resolve(raw);
    if (!(await isDir(target))) {
      runs.push(await loadSingleRun(target));
      continue;
    }
    const reportFile = path.join(target, "report.json");
    if (await fs.stat(reportFile).then(s => s.isFile()).catch(() => false)) {
      runs.push(await loadSingleRun(reportFile));
      continue;
    }
    const childDirs = (await fs.readdir(target, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => e.name).sort();
    if (childDirs.length > 0) {
      for (const name of childDirs) runs.push(await loadSingleRun(path.join(target, name)));
    } else {
      runs.push(await loadSingleRun(target));
    }
  }
  return runs;
}

async function defaultBaselinePaths(): Promise<string[]> {
  const dirs = (await fs.readdir(BASELINES_DIR, { withFileTypes: true }).catch(() => [])).filter(e => e.isDirectory()).map(e => e.name).sort();
  for (const dir of dirs) {
    const base = path.join(BASELINES_DIR, dir);
    const runDirs = (await fs.readdir(base, { withFileTypes: true }).catch(() => []))
      .filter(e => e.isDirectory() && /^run-\d+$/.test(e.name))
      .map(e => e.name)
      .sort((a, b) => Number(a.slice(4)) - Number(b.slice(4)));
    if (runDirs.length >= 2) return runDirs.map(name => path.join(base, name, "report.json"));
  }
  return [];
}

async function defaultCandidatePaths(reviewDir: string): Promise<string[]> {
  const runsDir = path.join(reviewDir, "runs");
  if (!(await isDir(runsDir))) return [];
  const childDirs = (await fs.readdir(runsDir, { withFileTypes: true })).filter(e => e.isDirectory()).map(e => path.join(runsDir, e.name)).sort();
  if (childDirs.length > 0) return childDirs;
  const files = (await fs.readdir(runsDir)).filter(f => f.endsWith(".json")).sort().map(f => path.join(runsDir, f));
  return files;
}

async function collectTraceFiles(target: string, out: string[]): Promise<void> {
  const stat = await fs.stat(target);
  if (stat.isFile()) {
    if (target.endsWith(".jsonl")) out.push(target);
    return;
  }
  const entries = await fs.readdir(target, { withFileTypes: true });
  for (const e of entries.sort((a, b) => a.name.localeCompare(b.name))) {
    const full = path.join(target, e.name);
    if (e.isDirectory()) await collectTraceFiles(full, out);
    else if (e.isFile() && e.name.endsWith(".jsonl")) out.push(full);
  }
}

async function loadTraces(targets: string[]): Promise<TraceEventLike[]> {
  const files: string[] = [];
  for (const t of targets) await collectTraceFiles(path.resolve(t), files).catch(() => {});
  const events: TraceEventLike[] = [];
  for (const file of files) {
    const raw = await fs.readFile(file, "utf8");
    for (const line of raw.split("\n")) {
      if (!line.trim()) continue;
      try {
        const parsed = JSON.parse(line) as unknown;
        if (parsed && typeof parsed === "object") events.push(parsed as TraceEventLike);
      } catch { /* malformed trace line ignored */ }
    }
  }
  return events;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));
  if (!args.stage) throw new Error("--stage N is required");

  const gates = (await readJson(args.gates)) as GatesConfig;
  const reviewDir = path.join(REVIEWS_DIR, `stage-${args.stage}`);
  const outPath = args.out ?? path.join(reviewDir, "REPORT.md");

  const baselinePaths = args.baseline ?? await defaultBaselinePaths();
  if (baselinePaths.length === 0) throw new Error("No baseline runs found (benchmarks/baselines/*/run-*); pass --baseline");
  const baseline = await loadRuns(baselinePaths);

  const candidatePaths = args.candidate ?? await defaultCandidatePaths(reviewDir);
  if (candidatePaths.length === 0) throw new Error(`No candidate runs found in ${path.join(reviewDir, "runs")}; pass --candidate`);
  const candidate = await loadRuns(candidatePaths);

  const traceTargets = args.traces ?? [path.join(reviewDir, "traces")];
  const traces = await loadTraces(traceTargets);

  const probesPath = args.probes ? path.resolve(args.probes) : path.join(reviewDir, "probes.json");
  let probes: Record<string, unknown> = {};
  if (await fs.stat(probesPath).then(s => s.isFile()).catch(() => false)) {
    const parsed = await readJson(probesPath);
    if (parsed && typeof parsed === "object" && !Array.isArray(parsed)) probes = parsed as Record<string, unknown>;
  }

  const verdict = runAcceptance({ stage: args.stage, gates, baseline, candidate, traces, probes });
  await writeAcceptanceReport(verdict, outPath);

  for (const o of verdict.outcomes) {
    console.log(`${o.passed ? "PASS" : "FAIL"} [${o.category}] ${o.id}: ${o.detail}`);
  }
  console.log(`\nStage ${verdict.stage}: ${verdict.passed ? "PASS" : "FAIL"}`);
  console.log(`Report: ${outPath}`);
  process.exitCode = verdict.passed ? 0 : 1;
}

main().catch(error => {
  console.error(`acceptance error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 2;
});

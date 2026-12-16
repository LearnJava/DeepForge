import fs from "node:fs/promises";
import path from "node:path";

/** Metrics contract — plan 0.3, mechanical extraction only. */
export interface BenchmarkMetrics {
  taskId: string;
  success: boolean;
  tokens: { in: number; out: number; cached: number };
  costUsd: number | null;
  requests: number;
  toolCalls: number;
  repeatedActions: number;
  latencyMs: number;
  regression: boolean;
  filesRead: number;
  filesModified: number;
  testRuns: number;
  stepsToCompletion: number;
  contextCompactions: number;
  reReadRatio: number;
  falseCompletion: boolean;
  /** Share of tokens spent on turns with no mechanical progress signal (ADR-013). */
  noProgressTokenShare: number | null;
  /** Controller interventions observed in a successful run (ADR-013). */
  falseInterventions: number;
  errors: string[];
}

export interface CheckResult {
  id: string;
  type: string;
  /** true/false for automated checks; null for manual (excluded from success). */
  passed: boolean | null;
  detail?: string;
}

export interface TaskRunResult {
  taskId: string;
  difficulty: string;
  scenario?: string;
  /** Final verdict status: agent status, "error" (no activity), "invalid_task". */
  status?: string;
  success: boolean;
  /** True when proof checks are all manual — auto-success is impossible. */
  pendingManual?: boolean;
  /** Path to bench-diff.patch captured before post-run check injection. */
  diffPath?: string;
  metrics: BenchmarkMetrics;
  preChecks: CheckResult[];
  postChecks: CheckResult[];
  sessionId: string;
  workspace: string;
  wallClockMs: number;
  /** kill-resume: transcript lines at kill moment. */
  killBoundaryLines?: number;
  /** kill-resume: actual tool_activity count observed at kill. */
  killAtToolActivityActual?: number;
  error?: string;
}

export interface BenchmarkReport {
  tag: string;
  date: string;
  node: string;
  results: TaskRunResult[];
}

export function buildReport(tag: string, results: TaskRunResult[]): BenchmarkReport {
  return { tag, date: new Date().toISOString(), node: process.version, results };
}

export function reportToMarkdown(report: BenchmarkReport): string {
  const lines: string[] = [
    `# Benchmark report — ${report.tag}`,
    ``,
    `Date: ${report.date} · Node ${report.node} · tasks: ${report.results.length}`,
    ``,
    `| task | diff | success | tokens in/out/cached | cost USD | req | tools | repeats | filesR | filesM | tests | steps | compactions | reRead | falseCompl | regress | ms |`,
    `|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|`
  ];
  for (const r of report.results) {
    const m = r.metrics;
    lines.push(`| ${r.taskId} | ${r.difficulty} | ${m.success ? "PASS" : "FAIL"} | ${m.tokens.in}/${m.tokens.out}/${m.tokens.cached} | ${m.costUsd === null ? "n/a" : m.costUsd.toFixed(4)} | ${m.requests} | ${m.toolCalls} | ${m.repeatedActions} | ${m.filesRead} | ${m.filesModified} | ${m.testRuns} | ${m.stepsToCompletion} | ${m.contextCompactions} | ${m.reReadRatio.toFixed(2)} | ${m.falseCompletion ? "YES" : ""} | ${m.regression ? "YES" : ""} | ${Math.round(m.latencyMs)} |`);
  }
  const failed = report.results.filter(r => !r.metrics.success);
  if (failed.length) {
    lines.push(``, `## Failures`);
    for (const r of failed) {
      lines.push(``, `### ${r.taskId}`);
      for (const c of r.postChecks.filter(c => c.passed === false)) {
        lines.push(`- ✗ ${c.id} (${c.type}): ${c.detail ?? ""}`);
      }
      for (const e of r.metrics.errors) lines.push(`- error: ${e}`);
    }
  }
  return lines.join("\n") + "\n";
}

export async function writeReport(report: BenchmarkReport, resultsDir: string): Promise<{ jsonPath: string; mdPath: string }> {
  await fs.mkdir(resultsDir, { recursive: true });
  const base = `${report.tag}-${report.date.slice(0, 10)}`;
  const jsonPath = path.join(resultsDir, `${base}.json`);
  const mdPath = path.join(resultsDir, `${base}.md`);
  await fs.writeFile(jsonPath, JSON.stringify(report, null, 2), "utf8");
  await fs.writeFile(mdPath, reportToMarkdown(report), "utf8");
  return { jsonPath, mdPath };
}

import fs from "node:fs/promises";
import path from "node:path";
import type { BenchmarkReport, TaskRunResult } from "./report.js";

/**
 * Stage Review verdict engine (plan 0.5): reads gates.json + candidate and
 * baseline results + traces, evaluates every gate (probe/target/guard/wiring/
 * veto) and renders the REPORT.md. Thresholds live only in gates.json.
 */

export interface StageGates {
  probes?: Record<string, unknown>;
  targets?: Record<string, unknown>;
  guards?: Record<string, unknown>;
  observational?: Record<string, unknown>;
  wiring?: string[];
}

export interface GatesConfig {
  runsPerTask: number;
  noiseBandFromBaselineDoubleRun?: boolean;
  overheadBudget?: Record<string, number>;
  stages: Record<string, StageGates>;
  final?: Record<string, unknown>;
}

export interface TraceEventLike {
  type?: string;
  [key: string]: unknown;
}

export interface AcceptanceInput {
  stage: string;
  gates: GatesConfig;
  baseline: BenchmarkReport[];
  candidate: BenchmarkReport[];
  traces: TraceEventLike[];
  probes?: Record<string, unknown>;
}

export type GateCategory = "probe" | "target" | "guard" | "observational" | "wiring" | "veto" | "final";

export interface GateOutcome {
  id: string;
  category: GateCategory;
  passed: boolean;
  detail: string;
}

export interface TaskMedianRow {
  taskId: string;
  difficulty: string;
  baseline: Record<string, number | null>;
  candidate: Record<string, number | null>;
  noise: Record<string, number>;
}

export interface AcceptanceVerdict {
  stage: string;
  passed: boolean;
  baselineRuns: number;
  candidateRuns: number;
  outcomes: GateOutcome[];
  taskRows: TaskMedianRow[];
}

const ROW_METRICS = [
  "success", "totalTokens", "repeatedActions", "reReadRatio", "falseCompletion",
  "regression", "requests", "toolCalls", "filesRead", "stepsToCompletion",
  "contextCompactions", "latencyMs", "costUsd"
];

function metricValue(r: TaskRunResult, metric: string): number | null {
  const m = r.metrics;
  switch (metric) {
    case "success": return m.success ? 1 : 0;
    case "totalTokens": return m.tokens.in + m.tokens.out;
    case "tokensCached": return m.tokens.cached;
    case "costUsd": return m.costUsd;
    case "falseCompletion": return m.falseCompletion ? 1 : 0;
    case "regression": return m.regression ? 1 : 0;
    case "repeatedActions": return m.repeatedActions;
    case "reReadRatio": return m.reReadRatio;
    case "requests": return m.requests;
    case "toolCalls": return m.toolCalls;
    case "filesRead": return m.filesRead;
    case "filesModified": return m.filesModified;
    case "testRuns": return m.testRuns;
    case "stepsToCompletion": return m.stepsToCompletion;
    case "contextCompactions": return m.contextCompactions;
    case "latencyMs": return m.latencyMs;
    default: {
      const v = (m as unknown as Record<string, unknown>)[metric];
      if (typeof v === "number") return v;
      if (typeof v === "boolean") return v ? 1 : 0;
      return null;
    }
  }
}

type DifficultyFilter = "all" | "small" | "medium" | "hard" | "small+medium" | "medium+hard";
type Aggregate = "sum" | "mean";

interface MetricQuery {
  metric: string;
  filter: DifficultyFilter;
  agg: Aggregate;
}

const QUERY_TABLE: Record<string, MetricQuery> = {
  repeatedActions: { metric: "repeatedActions", filter: "all", agg: "sum" },
  reReadRatio: { metric: "reReadRatio", filter: "all", agg: "mean" },
  smallSuccess: { metric: "success", filter: "small", agg: "mean" },
  smallTokens: { metric: "totalTokens", filter: "small", agg: "sum" },
  tokensCost: { metric: "totalTokens", filter: "all", agg: "sum" },
  tokens: { metric: "totalTokens", filter: "all", agg: "sum" },
  evidenceCoverage: { metric: "evidenceCoverage", filter: "all", agg: "mean" },
  regressionRate: { metric: "regression", filter: "all", agg: "mean" },
  regression: { metric: "regression", filter: "all", agg: "mean" },
  completionRateSmallMedium: { metric: "success", filter: "small+medium", agg: "mean" },
  turns: { metric: "stepsToCompletion", filter: "all", agg: "sum" },
  noProgressTokenShare: { metric: "noProgressTokenShare", filter: "all", agg: "mean" },
  successRate: { metric: "success", filter: "all", agg: "mean" },
  success: { metric: "success", filter: "all", agg: "mean" },
  falseInterventions: { metric: "falseInterventions", filter: "all", agg: "sum" },
  toolCallsToRootCause: { metric: "toolCallsToRootCause", filter: "all", agg: "sum" },
  filesRead: { metric: "filesRead", filter: "all", agg: "sum" },
  hardSuccess: { metric: "success", filter: "hard", agg: "mean" },
  indexTime: { metric: "indexTime", filter: "all", agg: "sum" },
  providerCachedTokens: { metric: "tokensCached", filter: "all", agg: "sum" },
  recall: { metric: "recall", filter: "all", agg: "mean" },
  cost: { metric: "costUsd", filter: "all", agg: "sum" },
  costUsd: { metric: "costUsd", filter: "all", agg: "sum" },
  falseCompletion: { metric: "falseCompletion", filter: "all", agg: "mean" }
};

const SCOPES: { suffix: string; filter: DifficultyFilter }[] = [
  { suffix: "SmallMedium", filter: "small+medium" },
  { suffix: "MediumHard", filter: "medium+hard" },
  { suffix: "Small", filter: "small" },
  { suffix: "Medium", filter: "medium" },
  { suffix: "Hard", filter: "hard" }
];

function queryFor(rawKey: string): MetricQuery {
  const explicit = QUERY_TABLE[rawKey];
  if (explicit) return explicit;
  for (const { suffix, filter } of SCOPES) {
    if (!rawKey.endsWith(suffix)) continue;
    const base = rawKey.slice(0, -suffix.length);
    const mapped = QUERY_TABLE[base];
    if (mapped) return { ...mapped, filter };
    if (base) return { metric: base, filter, agg: "mean" };
  }
  return { metric: rawKey, filter: "all", agg: "mean" };
}

type GateMode = "plain" | "delta" | "reduction";

interface ResolvedGate {
  query: MetricQuery;
  mode: GateMode;
}

function resolveGate(key: string): ResolvedGate {
  if (key.endsWith("Delta")) return { query: queryFor(key.slice(0, -"Delta".length)), mode: "delta" };
  if (key.endsWith("Reduction")) return { query: queryFor(key.slice(0, -"Reduction".length)), mode: "reduction" };
  return { query: queryFor(key), mode: "plain" };
}

const DIFFICULTY_FILTER: Record<DifficultyFilter, (d: string) => boolean> = {
  all: () => true,
  small: d => d === "small",
  medium: d => d === "medium",
  hard: d => d === "hard",
  "small+medium": d => d === "small" || d === "medium",
  "medium+hard": d => d === "medium" || d === "hard"
};

function perRunAggregate(report: BenchmarkReport, query: MetricQuery): number | null {
  const values: number[] = [];
  for (const r of report.results) {
    if (!DIFFICULTY_FILTER[query.filter](r.difficulty)) continue;
    const v = metricValue(r, query.metric);
    if (v === null) return null;
    values.push(v);
  }
  if (values.length === 0) return null;
  if (query.agg === "sum") return values.reduce((a, b) => a + b, 0);
  return values.reduce((a, b) => a + b, 0) / values.length;
}

function noiseBetween(values: (number | null)[]): number {
  const nums = values.filter((v): v is number => v !== null && v !== undefined);
  if (nums.length < 2) return 0;
  return Math.max(...nums) - Math.min(...nums);
}

function median(values: (number | null)[]): number | null {
  if (values.length === 0 || values.some(v => v === null)) return null;
  const sorted = (values as number[]).slice().sort((a, b) => a - b);
  const mid = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 1 ? sorted[mid]! : (sorted[mid - 1]! + sorted[mid]!) / 2;
}

function fmt(v: number | null): string {
  if (v === null) return "n/a";
  return Number.isInteger(v) ? String(v) : v.toFixed(4);
}

/** Evaluates one gate expression against candidate value / baseline value / noise band. */
function evaluateExpr(exprRaw: string, value: number | null, baseline: number | null, noise: number): { pass: boolean; detail: string } {
  const expr = exprRaw.trim();
  if (value === null) return { pass: false, detail: `metric unavailable (expr "${expr}")` };

  const comparators: Record<string, (a: number, b: number) => boolean> = {
    "<": (a, b) => a < b,
    "<=": (a, b) => a <= b,
    ">": (a, b) => a > b,
    ">=": (a, b) => a >= b,
    "=": (a, b) => a === b
  };

  const beyondNoise = /\s+beyond\s+noise$/i.test(expr);
  const core = beyondNoise ? expr.replace(/\s+beyond\s+noise$/i, "").trim() : expr;

  if (/^parity\s+within\s+noise$/i.test(core)) {
    if (baseline === null) return { pass: false, detail: "baseline unavailable" };
    const diff = Math.abs(value - baseline);
    return { pass: diff <= noise, detail: `|${fmt(value)} - ${fmt(baseline)}| = ${fmt(diff)} ${diff <= noise ? "<=" : ">"} noise ${fmt(noise)}` };
  }
  if (/^not\s+collapsed$/i.test(core)) {
    if (baseline === null) return { pass: false, detail: "baseline unavailable" };
    return { pass: value >= baseline, detail: `${fmt(value)} ${value >= baseline ? ">=" : "<"} baseline ${fmt(baseline)}` };
  }

  let op = "";
  let rhs: number | null = null;
  let rhsLabel = "";
  let m = /^(<=|>=|<|>|=)\s*baseline\s*\*\s*(-?\d+(?:\.\d+)?)$/i.exec(core);
  if (m && baseline !== null) {
    op = m[1]!;
    rhs = baseline * Number(m[2]);
    rhsLabel = `baseline*${m[2]} (${fmt(rhs)})`;
  }
  if (rhs === null) {
    m = /^(<=|>=|<|>|=)\s*baseline$/i.exec(core);
    if (m && baseline !== null) {
      op = m[1]!;
      rhs = baseline;
      rhsLabel = `baseline (${fmt(baseline)})`;
    }
  }
  if (rhs === null) {
    m = /^(<=|>=|<|>|=)\s*(-?\d+(?:\.\d+)?)$/.exec(core);
    if (m) {
      op = m[1]!;
      rhs = Number(m[2]);
      rhsLabel = fmt(rhs);
    }
  }
  if (rhs === null || !op) return { pass: false, detail: `unsupported gate expression "${exprRaw}"` };

  const pass = comparators[op]!(value, rhs);
  let detail = `${fmt(value)} ${op} ${rhsLabel}${pass ? "" : " - FAIL"}`;
  if (beyondNoise && pass && (op === "<" || op === "<=" || op === ">" || op === ">=")) {
    const improvement = op === "<" || op === "<=" ? rhs - value : value - rhs;
    if (!(improvement > noise)) {
      return { pass: false, detail: `${detail}; delta ${fmt(improvement)} within noise band ${fmt(noise)}` };
    }
    detail += `; delta ${fmt(improvement)} > noise ${fmt(noise)}`;
  } else if (beyondNoise && pass && (op === "=")) {
    detail += "; equality has no delta beyond noise";
  }
  return { pass, detail };
}

function evaluateMetricGate(
  key: string,
  spec: unknown,
  input: AcceptanceInput,
  category: GateCategory
): GateOutcome {
  const resolved = resolveGate(key);
  const baseRuns = input.baseline.map(r => perRunAggregate(r, resolved.query));
  const candRuns = input.candidate.map(r => perRunAggregate(r, resolved.query));
  const baseMedian = median(baseRuns);
  const candMedian = median(candRuns);
  const noiseEnabled = input.gates.noiseBandFromBaselineDoubleRun !== false;
  const baseNoise = noiseEnabled ? noiseBetween(baseRuns) : 0;

  let value: number | null;
  let exprBaseline: number | null;
  let noise: number;
  if (resolved.mode === "delta") {
    value = baseMedian === null || candMedian === null ? null : candMedian - baseMedian;
    exprBaseline = 0;
    noise = baseNoise;
  } else if (resolved.mode === "reduction") {
    if (baseMedian === null || candMedian === null) value = null;
    else if (baseMedian === 0) value = candMedian === 0 ? 0 : -1;
    else value = (baseMedian - candMedian) / Math.abs(baseMedian);
    exprBaseline = 0;
    noise = baseMedian && baseMedian !== 0 ? baseNoise / Math.abs(baseMedian) : 0;
  } else {
    value = candMedian;
    exprBaseline = baseMedian;
    noise = baseNoise;
  }

  let expr: string;
  if (typeof spec === "string") expr = spec;
  else if (typeof spec === "number") expr = `<= ${spec}`;
  else if (typeof spec === "boolean") expr = spec ? ">= 1" : "<= 0";
  else return { id: key, category, passed: false, detail: "unsupported gate spec" };

  let res = evaluateExpr(expr, value, exprBaseline, noise);
  // Every delta target is noise-aware even when the expression omits the
  // explicit "beyond noise" suffix: a delta inside the noise band is not a FAIL.
  if (
    resolved.mode === "delta" &&
    !/beyond\s+noise$/i.test(expr) &&
    value !== null &&
    Math.abs(value) <= noise
  ) {
    res = { pass: true, detail: `delta ${fmt(value)} within noise band ${fmt(noise)} (not significant)` };
  }
  if (category === "observational") {
    const modeLabel = resolved.mode === "plain" ? "" : ` [${resolved.mode}]`;
    return {
      id: key,
      category,
      passed: true,
      detail: `${res.detail}${res.pass ? "" : " [not met, observational]"}${modeLabel}`
    };
  }
  const modeLabel = resolved.mode === "plain" ? "" : ` [${resolved.mode}]`;
  return { id: key, category, passed: res.pass, detail: `${res.detail}${modeLabel}` };
}

function evaluateProbe(key: string, spec: unknown, probes: Record<string, unknown>): GateOutcome {
  const actual = probes[key];
  if (actual === undefined) {
    return { id: key, category: "probe", passed: false, detail: "probe result missing" };
  }
  if (typeof spec === "boolean") {
    const pass = actual === spec;
    return { id: key, category: "probe", passed: pass, detail: `expected ${spec}, got ${String(actual)}` };
  }
  if (typeof spec === "number") {
    if (/Max$/.test(key)) {
      const pass = typeof actual === "number" && actual <= spec;
      return { id: key, category: "probe", passed: pass, detail: `expected <= ${spec}, got ${String(actual)}` };
    }
    if (/Min$/.test(key)) {
      const pass = typeof actual === "number" && actual >= spec;
      return { id: key, category: "probe", passed: pass, detail: `expected >= ${spec}, got ${String(actual)}` };
    }
    const pass = actual === spec;
    return { id: key, category: "probe", passed: pass, detail: `expected ${spec}, got ${String(actual)}` };
  }
  if (typeof spec === "string") {
    const pass = String(actual) === spec;
    return { id: key, category: "probe", passed: pass, detail: `expected ${spec}, got ${String(actual)}` };
  }
  return { id: key, category: "probe", passed: false, detail: "unsupported probe spec" };
}

function evaluateStrategyChangeAfterLoop(traces: TraceEventLike[]): GateOutcome {
  const bySession = new Map<string, TraceEventLike[]>();
  for (const t of traces) {
    const key = typeof t.sessionId === "string" ? t.sessionId : "__global";
    const list = bySession.get(key) ?? [];
    list.push(t);
    bySession.set(key, list);
  }
  let loops = 0;
  let changed = 0;
  for (const events of bySession.values()) {
    for (let i = 0; i < events.length; i++) {
      const ev = events[i]!;
      if (ev.type !== "loop.detected") continue;
      const payload = ev.payload as Record<string, unknown> | undefined;
      if (typeof payload?.controllerStrategy !== "string" || typeof payload.nextAction !== "string") continue;
      loops++;
      const loopKey = typeof payload.callKey === "string" ? payload.callKey : "";
      for (let j = i + 1; j < events.length; j++) {
        const next = events[j]!;
        if (next.type !== "tool.called") continue;
        const nextPayload = next.payload as Record<string, unknown> | undefined;
        if (nextPayload?.blocked === true) continue;
        if (typeof nextPayload?.callKey === "string" && nextPayload.callKey !== loopKey) {
          changed++;
          break;
        }
      }
    }
  }
  return {
    id: "strategyChangeAfterLoop",
    category: "wiring",
    passed: changed > 0,
    detail: changed > 0
      ? `${changed} loop event(s) followed by a different tool call`
      : `no loop.detected with controllerStrategy followed by a different tool call (${loops} loop event(s))`
  };
}

function evaluateWiring(wiring: string[], traces: TraceEventLike[]): GateOutcome[] {
  const counts = new Map<string, number>();
  for (const t of traces) {
    if (typeof t.type === "string") counts.set(t.type, (counts.get(t.type) ?? 0) + 1);
  }
  return wiring.map(event => {
    if (event === "strategyChangeAfterLoop") return evaluateStrategyChangeAfterLoop(traces);
    const count = counts.get(event) ?? 0;
    return {
      id: event,
      category: "wiring" as const,
      passed: count > 0,
      detail: count > 0 ? `${count} event(s) in candidate traces` : "missing in candidate traces"
    };
  });
}

function evaluateVetoes(input: AcceptanceInput): GateOutcome[] {
  const taskIds = new Set<string>();
  for (const r of input.baseline) for (const t of r.results) taskIds.add(t.taskId);
  for (const r of input.candidate) for (const t of r.results) taskIds.add(t.taskId);

  const outcomes: GateOutcome[] = [];
  for (const taskId of [...taskIds].sort()) {
    const baseSolved = input.baseline.some(r => r.results.some(t => t.taskId === taskId && t.success));
    if (!baseSolved) continue;
    const candFlags = input.candidate.map(r => {
      const t = r.results.find(x => x.taskId === taskId);
      return t && t.success ? 1 : 0;
    });
    const candMedian = median(candFlags);
    if (candMedian === null || candMedian < 0.5) {
      outcomes.push({
        id: taskId,
        category: "veto",
        passed: false,
        detail: `solved in baseline but not in candidate (success rate ${fmt((candMedian ?? 0) * 100)}%)`
      });
    }
  }
  if (outcomes.length === 0) {
    return [{ id: "per-task-veto", category: "veto", passed: true, detail: "no task regressed from solved to unsolved" }];
  }
  return outcomes;
}

function buildTaskRows(input: AcceptanceInput, metricNames: string[]): TaskMedianRow[] {
  const taskInfo = new Map<string, { difficulty: string }>();
  for (const report of [...input.baseline, ...input.candidate]) {
    for (const r of report.results) if (!taskInfo.has(r.taskId)) taskInfo.set(r.taskId, { difficulty: r.difficulty });
  }
  const rows: TaskMedianRow[] = [];
  for (const taskId of [...taskInfo.keys()].sort()) {
    const baseline: Record<string, number | null> = {};
    const candidate: Record<string, number | null> = {};
    const noise: Record<string, number> = {};
    for (const metric of metricNames) {
      const baseVals = input.baseline.map(r => {
        const t = r.results.find(x => x.taskId === taskId);
        return t ? metricValue(t, metric) : null;
      });
      const candVals = input.candidate.map(r => {
        const t = r.results.find(x => x.taskId === taskId);
        return t ? metricValue(t, metric) : null;
      });
      baseline[metric] = median(baseVals);
      candidate[metric] = median(candVals);
      const noiseEnabled = input.gates.noiseBandFromBaselineDoubleRun !== false;
      noise[metric] = noiseEnabled ? noiseBetween(baseVals) : 0;
    }
    rows.push({ taskId, difficulty: taskInfo.get(taskId)!.difficulty, baseline, candidate, noise });
  }
  return rows;
}

export function runAcceptance(input: AcceptanceInput): AcceptanceVerdict {
  const outcomes: GateOutcome[] = [];
  const metricNames = new Set<string>(ROW_METRICS);

  const isFinal = input.stage === "final";
  const stageGates = isFinal ? undefined : input.gates.stages[input.stage];
  if (!isFinal && !stageGates) throw new Error(`Unknown acceptance stage: ${input.stage}`);

  if (isFinal) {
    const finalGates = input.gates.final ?? {};
    const vetoes = evaluateVetoes(input).filter(o => o.category === "veto" && !o.passed);
    for (const [key, spec] of Object.entries(finalGates)) {
      if (key === "taskVeto") {
        const allowed = typeof spec === "number" ? spec : 0;
        outcomes.push({
          id: key,
          category: "final",
          passed: vetoes.length <= allowed,
          detail: `${vetoes.length} task veto(es), allowed <= ${allowed}`
        });
        continue;
      }
      const resolved = resolveGate(key);
      metricNames.add(resolved.query.metric);
      outcomes.push(evaluateMetricGate(key, spec, input, "final"));
    }
  } else {
    const gates = stageGates!;
    const probes = input.probes ?? {};
    for (const [key, spec] of Object.entries(gates.probes ?? {})) {
      outcomes.push(evaluateProbe(key, spec, probes));
    }
    for (const [key, spec] of Object.entries(gates.targets ?? {})) {
      metricNames.add(resolveGate(key).query.metric);
      outcomes.push(evaluateMetricGate(key, spec, input, "target"));
    }
    for (const [key, spec] of Object.entries(gates.guards ?? {})) {
      metricNames.add(resolveGate(key).query.metric);
      outcomes.push(evaluateMetricGate(key, spec, input, "guard"));
    }
    for (const [key, spec] of Object.entries(gates.observational ?? {})) {
      metricNames.add(resolveGate(key).query.metric);
      outcomes.push(evaluateMetricGate(key, spec, input, "observational"));
    }
    if (gates.wiring?.length) outcomes.push(...evaluateWiring(gates.wiring, input.traces));
    outcomes.push(...evaluateVetoes(input));
  }

  return {
    stage: input.stage,
    passed: outcomes.every(o => o.passed),
    baselineRuns: input.baseline.length,
    candidateRuns: input.candidate.length,
    outcomes,
    taskRows: buildTaskRows(input, [...metricNames])
  };
}

export function renderAcceptanceReport(verdict: AcceptanceVerdict): string {
  const lines: string[] = [
    `# Stage ${verdict.stage} acceptance review`,
    ``,
    `Generated: ${new Date().toISOString()}`,
    ``,
    `**Verdict: ${verdict.passed ? "PASS" : "FAIL"}**`,
    ``,
    `Runs: baseline=${verdict.baselineRuns}, candidate=${verdict.candidateRuns} (median verdict).`,
    ``,
    `## Gates`,
    ``,
    `| gate | category | result | detail |`,
    `|---|---|---|---|`
  ];
  for (const o of verdict.outcomes) {
    lines.push(`| ${o.id} | ${o.category} | ${o.passed ? "PASS" : "FAIL"} | ${o.detail.replace(/\|/g, "\\|")} |`);
  }
  const metrics = verdict.taskRows.length
    ? Object.keys(verdict.taskRows[0]!.baseline)
    : [];
  lines.push(``, `## Per-task medians`, ``, `| task | difficulty | metric | baseline | candidate | noise |`, `|---|---|---|---|---|---|`);
  for (const row of verdict.taskRows) {
    for (const metric of metrics) {
      lines.push(`| ${row.taskId} | ${row.difficulty} | ${metric} | ${fmt(row.baseline[metric] ?? null)} | ${fmt(row.candidate[metric] ?? null)} | ${fmt(row.noise[metric] ?? 0)} |`);
    }
  }
  return lines.join("\n") + "\n";
}

export async function writeAcceptanceReport(verdict: AcceptanceVerdict, outPath: string): Promise<string> {
  await fs.mkdir(path.dirname(outPath), { recursive: true });
  await fs.writeFile(outPath, renderAcceptanceReport(verdict), "utf8");
  return outPath;
}

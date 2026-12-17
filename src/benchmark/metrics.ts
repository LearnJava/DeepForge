import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import type { BenchmarkMetrics } from "./report.js";

/**
 * Mechanical metric extraction from session artifacts — never from the
 * model's self-report. Sources:
 *  - `.deepforge/sessions/<id>.state.json`  -> token/request/cost totals
 *  - `.deepforge/sessions/<id>.jsonl`       -> transcript (messages, compactions)
 *  - kill boundary line count               -> reReadRatio for kill-resume
 */

interface ToolCallRef { id: string; name: string; args: string }

interface TranscriptMessage {
  role: string;
  content?: string | null;
  /** Real DeepForge transcripts write flat {id,name,arguments}; OpenAI-style
   * nested {function:{name,arguments}} is also accepted. */
  tool_calls?: ({
    id?: string;
    name?: string;
    arguments?: string;
    function?: { name?: string; arguments?: string };
  })[];
  tool_call_id?: string;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

async function readJsonl(file: string): Promise<Record<string, unknown>[]> {
  try {
    const raw = await fs.readFile(file, "utf8");
    return raw.split("\n").filter(l => l.trim()).map(l => {
      try { return JSON.parse(l) as Record<string, unknown>; } catch { return {}; }
    });
  } catch {
    return [];
  }
}

export interface MetricsInput {
  taskId: string;
  workspace: string;
  sessionId: string;
  /** Final agent status ("completed" | "failed" | ...) or null if unknown. */
  finalStatus: string | null;
  /** Whether all automated acceptance checks passed (manual excluded). */
  success: boolean;
  /** True when a price schedule was configured — otherwise costUsd is null. */
  costUsdKnown: boolean;
  /** Transcript line count at kill moment (kill-resume scenario only). */
  killBoundaryLines?: number;
  latencyMs: number;
  regression: boolean;
  errors?: string[];
}

export async function computeMetrics(input: MetricsInput): Promise<BenchmarkMetrics> {
  const dir = path.join(input.workspace, ".deepforge", "sessions");
  const transcriptPath = path.join(dir, `${input.sessionId}.jsonl`);
  const statePath = path.join(dir, `${input.sessionId}.state.json`);

  const events = await readJsonl(transcriptPath);
  const boundary = input.killBoundaryLines ?? events.length;

  // Flatten messages; tool results are matched to calls by tool_call_id.
  const calls = new Map<string, ToolCallRef>();
  const ordered: { kind: "call" | "result"; call: ToolCallRef | undefined; result?: string; role: string }[] = [];
  const assistantTurns: { calls: ToolCallRef[]; results: Map<string, string> }[] = [];
  const callTurn = new Map<string, number>();
  let assistantMessages = 0;
  let toolMessages = 0;
  let compactions = 0;
  const readPathsPre = new Set<string>();
  const readPathsPost: string[] = [];
  const filesModified = new Set<string>();
  let testRuns = 0;

  for (let i = 0; i < events.length; i++) {
    const ev = events[i]!;
    if (ev.type === "state" && (ev.data as { status?: string })?.status === "compacted") compactions++;
    if (ev.type !== "message") continue;
    const msg = ev.data as TranscriptMessage;
    if (msg.role === "assistant") {
      assistantMessages++;
      const turnIdx = assistantTurns.length;
      const turn = { calls: [] as ToolCallRef[], results: new Map<string, string>() };
      assistantTurns.push(turn);
      for (const tc of msg.tool_calls ?? []) {
        const ref: ToolCallRef = {
          id: tc.id ?? `missing-${calls.size}`,
          name: tc.name ?? tc.function?.name ?? "",
          args: tc.arguments ?? tc.function?.arguments ?? "{}"
        };
        calls.set(ref.id, ref);
        callTurn.set(ref.id, turnIdx);
        turn.calls.push(ref);
        ordered.push({ kind: "call", call: ref, role: "assistant" });
        if (ref.name === "write_file" || ref.name === "apply_patch") {
          try {
            const args = JSON.parse(ref.args) as Record<string, unknown>;
            if (typeof args.path === "string") filesModified.add(args.path);
            if (Array.isArray(args.edits)) {
              for (const e of args.edits as { path?: string }[]) if (e.path) filesModified.add(e.path);
            }
          } catch { /* unparseable args — ignore for file metrics */ }
        }
        if (ref.name === "run_command") {
          try {
            const args = JSON.parse(ref.args) as { command?: string };
            if (args.command && /npm test|tsx --test|cargo test|pytest|go test/.test(args.command)) testRuns++;
          } catch { /* ignore */ }
        }
      }
    } else if (msg.role === "tool") {
      toolMessages++;
      const ref = msg.tool_call_id ? calls.get(msg.tool_call_id) : undefined;
      const resultText = msg.content ?? "";
      ordered.push({ kind: "result", call: ref, result: resultText, role: "tool" });
      if (ref && msg.tool_call_id) {
        const turnIdx = callTurn.get(msg.tool_call_id);
        if (turnIdx !== undefined) assistantTurns[turnIdx]!.results.set(ref.id, resultText);
      }
      if (ref?.name === "read_file") {
        let p = "";
        try { p = String((JSON.parse(ref.args) as { path?: string }).path ?? ""); } catch { /* ignore */ }
        if (i < boundary) { if (p) readPathsPre.add(p); }
        else if (p) readPathsPost.push(p);
      }
    }
  }

  // repeatedActions: identical (name, args, result) beyond first occurrence.
  // Results carry their call ref via tool_call_id — pairing is exact even for
  // multi-call turns.
  const seen = new Set<string>();
  let repeatedActions = 0;
  for (const item of ordered) {
    if (item.kind !== "result" || !item.call) continue;
    const key = `${item.call.name}:${stableStringify(safeParse(item.call.args))}:${stableStringify(item.result)}`;
    if (seen.has(key)) repeatedActions++;
    else seen.add(key);
  }

  // reReadRatio: post-kill reads of paths already read pre-kill.
  let reReadRatio = 0;
  if (input.killBoundaryLines !== undefined) {
    if (readPathsPost.length === 0) reReadRatio = 0;
    else {
      const reread = readPathsPost.filter(p => readPathsPre.has(p)).length;
      reReadRatio = reread / readPathsPost.length;
    }
  }

  // Totals from runtime state.
  let tokensIn = 0, tokensOut = 0, tokensCached = 0, requests = 0, costUsd: number | null = null;
  try {
    const state = JSON.parse(await fs.readFile(statePath, "utf8")) as {
      totals?: { requests?: number; promptTokens?: number; completionTokens?: number; cachedTokens?: number; costUsd?: number };
    };
    const t = state.totals ?? {};
    requests = t.requests ?? 0;
    tokensIn = t.promptTokens ?? 0;
    tokensOut = t.completionTokens ?? 0;
    tokensCached = t.cachedTokens ?? 0;
    if (input.costUsdKnown) costUsd = t.costUsd ?? null;
  } catch { /* no state file — zeros */ }

  const filesRead = ordered.filter(o => o.kind === "call" && o.call?.name === "read_file").length;

  // ADR-014: no-progress prompt-token share from TaskState-element deltas and
  // per-turn provider prompt usage in bench-events.jsonl (ordered pairing).
  const progressState = newTurnProgressState();
  const turnProgressed = assistantTurns.map(turn => turnHasProgress(turn, progressState));
  const turnTokens = await readTurnPromptTokens(path.join(input.workspace, "bench-events.jsonl"));
  let noProgressTokenShare: number | null = null;
  if (turnTokens.length > 0 && assistantTurns.length > 0) {
    let total = 0;
    let noProgress = 0;
    for (let i = 0; i < assistantTurns.length; i++) {
      const tokens = turnTokens[i] ?? 0;
      total += tokens;
      if (!turnProgressed[i]) noProgress += tokens;
    }
    noProgressTokenShare = total > 0 ? noProgress / total : null;
  }

  // ADR-014: an intervention at turn t is false when there was progress in
  // [t - w, t] or [t, t + w], where w = maxStepsWithoutProgress.
  let falseInterventions = 0;
  const traceEvents = await readJsonl(path.join(dir, `${input.sessionId}.trace.jsonl`));
  let windowSize = Number(process.env.DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS ?? 6);
  if (!Number.isFinite(windowSize) || windowSize <= 0) windowSize = 6;
  for (const e of traceEvents) {
    if (e.type !== "progress.stalled") continue;
    const candidate = (e.payload as { maxStepsWithoutProgress?: unknown } | undefined)?.maxStepsWithoutProgress;
    if (typeof candidate === "number" && candidate > 0) windowSize = candidate;
  }
  const hasProgressAround = (turn: number): boolean => {
    if (turnProgressed.length === 0) return false;
    const start = Math.max(0, turn - windowSize);
    const end = Math.min(turnProgressed.length - 1, turn + windowSize);
    for (let i = start; i <= end; i++) if (turnProgressed[i]) return true;
    return false;
  };
  for (const e of traceEvents) {
    const payload = e.payload as { controllerStrategy?: unknown; turn?: unknown } | undefined;
    if (typeof payload?.controllerStrategy !== "string" || payload.controllerStrategy.length === 0) continue;
    const turn = typeof payload.turn === "number" ? payload.turn : 0;
    if (hasProgressAround(turn)) falseInterventions++;
  }

  return {
    taskId: input.taskId,
    success: input.success,
    tokens: { in: tokensIn, out: tokensOut, cached: tokensCached },
    costUsd,
    requests,
    toolCalls: toolMessages,
    repeatedActions,
    latencyMs: input.latencyMs,
    regression: input.regression,
    filesRead,
    filesModified: filesModified.size,
    testRuns,
    stepsToCompletion: assistantMessages,
    contextCompactions: compactions,
    reReadRatio,
    falseCompletion: input.finalStatus === "completed" && !input.success,
    noProgressTokenShare,
    falseInterventions,
    errors: input.errors ?? []
  };
}

function isTestCommand(command: string): boolean {
  return /\b(npm\s+(test|run\s+test)|npx\s+(tsx\s+--test|vitest|jest)|node\s+--test|tsx\s+--test|pytest|cargo\s+test|go\s+test|vitest|jest|mocha)\b/i
    .test(command);
}

interface TurnProgressState {
  inspectedFiles: Map<string, string>;
  writeGenerations: Map<string, number>;
  diffFiles: Map<string, string>;
  verifiedFacts: Set<string>;
  plan: Map<string, string>;
  testResults: Map<string, string>;
}

function newTurnProgressState(): TurnProgressState {
  return {
    inspectedFiles: new Map(),
    writeGenerations: new Map(),
    diffFiles: new Map(),
    verifiedFacts: new Set(),
    plan: new Map(),
    testResults: new Map()
  };
}

function metricPath(value: string): string {
  return value.replace(/\\/g, "/").replace(/^\.\//, "");
}

function contentHash(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 16);
}

/** A turn progresses when it adds/changes an element of TaskState. */
function turnHasProgress(turn: { calls: ToolCallRef[]; results: Map<string, string> }, state: TurnProgressState): boolean {
  let progressed = false;
  for (const t of turn.calls) {
    const result = turn.results.get(t.id);
    if (result === undefined) continue;
    const args = safeParse(t.args) as Record<string, unknown> | undefined;
    if (!args || typeof args !== "object" || Array.isArray(args)) continue;
    const failed = result.startsWith("ERROR:");
    if (t.name === "read_file" && typeof args.path === "string") {
      if (failed) continue;
      const file = metricPath(args.path);
      const generation = state.writeGenerations.get(file) ?? 0;
      const hashKey = `${generation}`;
      if (state.inspectedFiles.get(file) !== hashKey) {
        state.inspectedFiles.set(file, hashKey);
        progressed = true;
      }
      continue;
    }
    if (t.name === "write_file" && typeof args.path === "string" && !failed) {
      const file = metricPath(args.path);
      const signature = contentHash(String(args.content ?? ""));
      if (state.diffFiles.get(file) !== signature) {
        state.diffFiles.set(file, signature);
        state.writeGenerations.set(file, (state.writeGenerations.get(file) ?? 0) + 1);
        progressed = true;
      }
      continue;
    }
    if (t.name === "apply_patch" && Array.isArray(args.edits) && !failed) {
      const signature = contentHash(stableStringify(args.edits));
      for (const edit of args.edits as { path?: unknown }[]) {
        if (typeof edit?.path !== "string") continue;
        const file = metricPath(edit.path);
        if (state.diffFiles.get(file) !== signature) {
          state.diffFiles.set(file, signature);
          state.writeGenerations.set(file, (state.writeGenerations.get(file) ?? 0) + 1);
          progressed = true;
        }
      }
      continue;
    }
    if (t.name === "update_task_state" && !failed) {
      const op = args.operation;
      if (op === "add_verified_fact") {
        const key = `${String(args.claim ?? "")}\0${String(args.evidenceId ?? "")}`;
        if (!state.verifiedFacts.has(key)) {
          state.verifiedFacts.add(key);
          progressed = true;
        }
      } else if (op === "update_plan" && Array.isArray(args.plan)) {
        for (const step of args.plan as { id?: unknown; status?: unknown }[]) {
          const id = String(step?.id ?? "");
          if (!id) continue;
          const status = String(step?.status ?? "");
          if (state.plan.get(id) !== status) {
            state.plan.set(id, status);
            progressed = true;
          }
        }
      }
      continue;
    }
    if (t.name === "run_command" && typeof args.command === "string" && isTestCommand(args.command)) {
      const signature = contentHash(result.slice(0, 200));
      if (state.testResults.get(args.command) !== signature) {
        state.testResults.set(args.command, signature);
        progressed = true;
      }
    }
  }
  return progressed;
}

async function readTurnPromptTokens(file: string): Promise<number[]> {
  const events = await readJsonl(file);
  const tokens: number[] = [];
  for (const ev of events) {
    if (ev.type !== "llm_response") continue;
    const usage = ev.usage as { promptTokens?: unknown } | undefined;
    tokens.push(typeof usage?.promptTokens === "number" ? usage.promptTokens : 0);
  }
  return tokens;
}

function safeParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return s; }
}

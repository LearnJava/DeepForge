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

  // ADR-013: no-progress token share from mechanical per-turn progress signals
  // and per-turn provider usage in bench-events.jsonl (ordered pairing).
  const progressState: TurnProgressState = {
    seenReads: new Set(),
    seenFacts: new Set(),
    resolvedHypotheses: new Set(),
    completedPlan: new Set(),
    testSignatures: new Map()
  };
  const turnProgressed = assistantTurns.map(turn => turnHasProgress(turn, progressState));
  const turnTokens = await readTurnTokens(path.join(input.workspace, "bench-events.jsonl"));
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

  // ADR-013: interventions counted only when the task run still succeeded.
  let falseInterventions = 0;
  if (input.success) {
    const traceEvents = await readJsonl(path.join(dir, `${input.sessionId}.trace.jsonl`));
    falseInterventions = traceEvents.filter(e => {
      const payload = e.payload as { controllerStrategy?: unknown } | undefined;
      return typeof payload?.controllerStrategy === "string" && payload.controllerStrategy.length > 0;
    }).length;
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
  seenReads: Set<string>;
  seenFacts: Set<string>;
  resolvedHypotheses: Set<string>;
  completedPlan: Set<string>;
  testSignatures: Map<string, string>;
}

function turnHasProgress(turn: { calls: ToolCallRef[]; results: Map<string, string> }, state: TurnProgressState): boolean {
  for (const t of turn.calls) {
    const result = turn.results.get(t.id);
    if (result === undefined || result.startsWith("ERROR:")) continue;
    const args = safeParse(t.args) as Record<string, unknown> | undefined;
    if (!args || typeof args !== "object") continue;
    if (t.name === "read_file" && typeof args.path === "string") {
      if (state.seenReads.has(args.path)) continue;
      state.seenReads.add(args.path);
      return true;
    }
    if (t.name === "write_file" || t.name === "apply_patch") return true;
    if (t.name === "update_task_state") {
      const op = args.operation;
      if (op === "add_verified_fact") {
        const key = `${String(args.claim ?? "")}\0${String(args.evidenceId ?? "")}`;
        if (!state.seenFacts.has(key)) {
          state.seenFacts.add(key);
          return true;
        }
      } else if (op === "mark_hypothesis" && (args.status === "confirmed" || args.status === "rejected")) {
        const key = `${String(args.claim ?? "")}\0${String(args.status)}`;
        if (!state.resolvedHypotheses.has(key)) {
          state.resolvedHypotheses.add(key);
          return true;
        }
      } else if (op === "update_plan" && Array.isArray(args.plan)) {
        for (const step of args.plan as { id?: unknown; status?: unknown }[]) {
          if (step?.status === "completed") {
            const id = String(step.id ?? "");
            if (!state.completedPlan.has(id)) {
              state.completedPlan.add(id);
              return true;
            }
          }
        }
      }
    }
    if (t.name === "run_command" && typeof args.command === "string" && isTestCommand(args.command)) {
      const signature = result.slice(0, 200);
      if (state.testSignatures.get(args.command) !== signature) {
        state.testSignatures.set(args.command, signature);
        return true;
      }
    }
  }
  return false;
}

async function readTurnTokens(file: string): Promise<number[]> {
  const events = await readJsonl(file);
  const tokens: number[] = [];
  for (const ev of events) {
    if (ev.type !== "llm_response") continue;
    const usage = ev.usage as { promptTokens?: unknown; completionTokens?: unknown } | undefined;
    const prompt = typeof usage?.promptTokens === "number" ? usage.promptTokens : 0;
    const completion = typeof usage?.completionTokens === "number" ? usage.completionTokens : 0;
    tokens.push(prompt + completion);
  }
  return tokens;
}

function safeParse(s: string): unknown {
  try { return JSON.parse(s); } catch { return s; }
}

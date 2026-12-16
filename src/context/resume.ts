import { createHash } from "node:crypto";
import type { ChatMessage } from "../types.js";
import type { Evidence, TaskState } from "../task/types.js";
import type { PendingIntent, RuntimeState } from "../storage/session-store.js";
import { buildContextPack, formatAsMessages } from "./builder.js";
import { DEFAULT_CONTEXT_MAX_TOKENS, DEFAULT_LAYER_BUDGETS } from "./budgeter.js";
import type { ContextPack, LayerBudgets } from "./types.js";

export interface ResumeMismatch {
  nextAction: string;
  planStep: string | null;
  reason: string;
}

export interface ResumeContextOptions {
  maxTokens?: number;
  layerBudgets?: Partial<LayerBudgets>;
  repoMap?: string;
  systemPrompt?: string;
  task?: string;
  unconfirmed?: PendingIntent[];
  /** Optional post-build pack transform (e.g. trace-based cost optimization). */
  transformPack?: (pack: ContextPack) => ContextPack;
}

export interface ResumeContextResult {
  pack: ContextPack;
  messages: ChatMessage[];
  mismatch: ResumeMismatch | null;
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

/** Stable content hash for a tool call's arguments (key order independent). */
export function hashIntentArgs(rawArgs: string): string {
  let normalized = rawArgs;
  try {
    normalized = stableStringify(JSON.parse(rawArgs));
  } catch { /* keep raw */ }
  return createHash("sha1").update(normalized).digest("hex");
}

/** Flags nextAction that diverges from the open/in-progress plan steps. */
export function detectPlanMismatch(state: TaskState): ResumeMismatch | null {
  const active = state.plan.filter(step => step.status === "in_progress");
  const open = state.plan.filter(step => step.status !== "completed");
  const candidates = active.length ? active : open;
  const nextAction = state.nextAction.trim();
  if (!nextAction) {
    if (active.length) {
      return {
        nextAction,
        planStep: active[0]!.description,
        reason: "in_progress plan step exists but nextAction is empty"
      };
    }
    return null;
  }
  if (!candidates.length) return null;
  const action = nextAction.toLowerCase();
  const matches = candidates.some(step => {
    const description = step.description.trim().toLowerCase();
    if (!description) return false;
    return action === description || action.includes(description) || description.includes(action);
  });
  if (matches) return null;
  return {
    nextAction,
    planStep: candidates[0]!.description,
    reason: "nextAction does not match any open plan step"
  };
}

/** Marks every started-but-unfinished intent as unconfirmed (idempotent). */
export function markUnconfirmedIntents(state: RuntimeState): PendingIntent[] {
  const unconfirmed: PendingIntent[] = [];
  for (const intent of state.pendingIntents) {
    if (intent.status !== "started") continue;
    intent.unconfirmed = true;
    unconfirmed.push(intent);
  }
  return unconfirmed;
}

export function formatUnconfirmedSideEffectsMessage(intents: PendingIntent[]): ChatMessage | undefined {
  if (!intents.length) return undefined;
  const lines = [
    "## Unconfirmed side effects from an interrupted session",
    "The following non-read tool call(s) started before the session stopped and have no recorded completion. Do not assume they succeeded; verify their effects before repeating them:"
  ];
  for (const intent of intents) {
    lines.push(`- ${intent.toolName} (callId=${intent.callId}, argsHash=${intent.argsHash}, startedAt=${new Date(intent.startedAt).toISOString()})`);
  }
  return { role: "user", content: lines.join("\n") };
}

function renderStateSummary(state: TaskState, evidence: Evidence[]): string {
  const lines: string[] = ["## Task state"];
  if (state.decisions.length) {
    lines.push("", "### Decisions");
    for (const decision of state.decisions) lines.push(`- ${decision.text} (reason: ${decision.reason})`);
  }
  const evidenceById = new Map(evidence.map(e => [e.id, e]));
  if (state.verifiedFacts.length) {
    lines.push("", "### Verified facts");
    for (const fact of state.verifiedFacts) {
      const ev = evidenceById.get(fact.evidenceId);
      lines.push(`- ${fact.claim} [${fact.evidenceId}${ev ? `: ${ev.summary}` : ""}]`);
    }
  }
  if (state.openHypotheses.length) {
    lines.push("", "### Hypotheses");
    for (const h of state.openHypotheses) {
      const extra = [h.test ? `test: ${h.test}` : "", h.rejectionReason ? `rejected: ${h.rejectionReason}` : ""]
        .filter(Boolean).join("; ");
      lines.push(`- [${h.status}] ${h.claim}${extra ? ` (${extra})` : ""}`);
    }
  }
  if (state.testResults.length) {
    lines.push("", "### Test results");
    for (const t of state.testResults) lines.push(`- [${t.result}] ${t.command}: ${t.summary} [${t.evidenceId}]`);
  }
  if (state.failedAttempts.length) {
    lines.push("", "### Failed attempts");
    for (const f of state.failedAttempts) lines.push(`- ${f.action} (${f.approach}): ${f.reason} — lesson: ${f.lesson}`);
  }
  if (evidence.length) {
    lines.push("", "### Evidence");
    for (const ev of evidence) lines.push(`- ${ev.id} [${ev.type}] ${ev.ref}: ${ev.summary}`);
  }
  return lines.join("\n");
}

/**
 * Builds the resume ContextPack directly from persisted TaskState + Evidence.
 * The pack is the first user message after system; unconfirmed side effects
 * are injected as a separate following user message.
 */
export function buildResumeContext(
  state: TaskState,
  evidence: Evidence[],
  options: ResumeContextOptions = {}
): ResumeContextResult {
  const marker = "[context compaction] Earlier history replaced by a structured context pack (reason: resume; TaskState and Evidence loaded from disk).";
  const files: string[] = [];
  for (const file of state.inspectedFiles) {
    const ruledOut = file.relevance === "ruled-out"
      ? " — ruled-out: do not re-read unless the file changed or a new reason appears"
      : "";
    files.push(`- ${file.path} (${file.relevance})${file.finding ? `: ${file.finding}` : ""}${ruledOut}`);
  }
  for (const file of state.changedFiles) {
    files.push(`- ${file.path} (changed: ${file.reason})`);
  }
  const built = buildContextPack({
    goal: `${state.goal || options.task || "(unspecified)"}\n\n${marker}`,
    criteria: state.acceptanceCriteria,
    constraints: state.constraints,
    plan: state.plan,
    nextAction: state.nextAction,
    openQuestions: state.openQuestions,
    lessons: state.failedAttempts.map(f => f.lesson),
    repoMap: options.repoMap ?? "",
    files: files.join("\n"),
    history: renderStateSummary(state, evidence)
  }, {
    maxTokens: options.maxTokens ?? DEFAULT_CONTEXT_MAX_TOKENS,
    layerBudgets: options.layerBudgets ?? DEFAULT_LAYER_BUDGETS
  });
  const pack = options.transformPack ? options.transformPack(built) : built;

  const messages = formatAsMessages(pack);
  if (options.systemPrompt && messages[0]?.role === "system") {
    messages[0] = { role: "system", content: `${options.systemPrompt}\n\n${messages[0].content ?? ""}` };
  }
  const unconfirmedMessage = formatUnconfirmedSideEffectsMessage(options.unconfirmed ?? []);
  if (unconfirmedMessage) messages.push(unconfirmedMessage);

  return {
    pack,
    messages,
    mismatch: detectPlanMismatch(state)
  };
}

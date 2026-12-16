import type { ChatMessage } from "../types.js";
import type { TraceEventType } from "../observability/events.js";
import type { TaskStateUpdater } from "../task/updater.js";
import type { TaskState } from "../task/types.js";
import { buildContextPack, contextPackLayerSizes, formatAsMessages, sanitizeRecentMessages } from "./builder.js";
import { DEFAULT_CONTEXT_MAX_TOKENS, DEFAULT_LAYER_BUDGETS } from "./budgeter.js";
import type { ContextPack, LayerBudgets } from "./types.js";

export const DEFAULT_COMPACTION_THRESHOLD = 0.8;

export type CompactionReason = "history_limit" | "resume" | "manual";

export interface CompactionTrace {
  append(type: TraceEventType, payload?: Record<string, unknown>): Promise<void>;
}

export interface CompactHistoryOptions {
  reason: CompactionReason;
  updater: TaskStateUpdater;
  maxTokens?: number;
  layerBudgets?: LayerBudgets;
  repoMap?: string;
  /** Prefix for the replacement system message (Agent SYSTEM_PROMPT). */
  systemPrompt?: string;
  /** Goal fallback when TaskState.goal is empty. */
  task?: string;
  trace?: CompactionTrace;
}

export interface ReconciliationDivergence {
  kind: "state_only" | "message_only";
  item: string;
  detail: string;
}

export interface CompactionResult {
  applied: boolean;
  messages: ChatMessage[];
  pack?: ContextPack;
  dropped: unknown[];
  messagesBefore: number;
  messagesAfter: number;
  missingAnchors: string[];
  divergences: ReconciliationDivergence[];
  error?: string;
}

const RECONCILIATION_WINDOW = 20;

/**
 * Compares TaskState anchors with the last 20 messages in both directions:
 * state entries absent from recent messages (state_only) and recent tool calls
 * whose effects were never recorded in state (message_only).
 */
export function reconcileTaskState(state: TaskState, messages: ChatMessage[]): ReconciliationDivergence[] {
  const recent = messages.filter(m => m.role !== "system").slice(-RECONCILIATION_WINDOW);
  const recentText = recent
    .map(m => [
      m.content ?? "",
      ...(m.tool_calls ?? []).map(c => `${c.name} ${c.arguments}`)
    ].join("\n"))
    .join("\n");
  const divergences: ReconciliationDivergence[] = [];
  const seen = new Set<string>();
  const push = (kind: ReconciliationDivergence["kind"], item: string, value: string) => {
    const key = `${kind}|${item}|${value}`;
    if (!value || seen.has(key)) return;
    seen.add(key);
    const detail = kind === "state_only"
      ? `${item} in TaskState is absent from the last ${RECONCILIATION_WINDOW} messages: ${value}`
      : `${item} in recent messages is absent from TaskState: ${value}`;
    divergences.push({ kind, item, detail });
  };

  for (const d of state.decisions) if (!recentText.includes(d.text)) push("state_only", "decision", d.text);
  for (const f of state.verifiedFacts) if (!recentText.includes(f.claim)) push("state_only", "verifiedFact", f.claim);
  for (const h of state.openHypotheses) if (!recentText.includes(h.claim)) push("state_only", "hypothesis", h.claim);
  for (const t of state.testResults) {
    const value = t.summary || t.command;
    if (!recentText.includes(value)) push("state_only", "testResult", value);
  }
  for (const f of state.changedFiles) if (!recentText.includes(f.path)) push("state_only", "changedFile", f.path);
  for (const f of state.failedAttempts) if (!recentText.includes(f.lesson)) push("state_only", "failedAttempt", f.lesson);

  const decisionTexts = new Set(state.decisions.map(d => d.text));
  const hypothesisClaims = new Set(state.openHypotheses.map(h => h.claim));
  const changedPaths = new Set(state.changedFiles.map(f => f.path));
  const inspectedPaths = new Set(state.inspectedFiles.map(f => f.path));
  const lessons = new Set(state.failedAttempts.map(f => f.lesson));
  for (const message of recent) {
    for (const call of message.tool_calls ?? []) {
      const args = parseArgs(call.arguments);
      if (!args) continue;
      if (call.name === "update_task_state") {
        if (args.operation === "add_decision" && typeof args.text === "string" && !decisionTexts.has(args.text)) {
          push("message_only", "decision", args.text);
        } else if (args.operation === "mark_hypothesis" && typeof args.claim === "string" && !hypothesisClaims.has(args.claim)) {
          push("message_only", "hypothesis", args.claim);
        } else if (args.operation === "add_failed_attempt" && typeof args.lesson === "string" && !lessons.has(args.lesson)) {
          push("message_only", "failedAttempt", args.lesson);
        }
      } else if (call.name === "write_file" && typeof args.path === "string") {
        const filePath = normalizePath(args.path);
        if (!changedPaths.has(filePath)) push("message_only", "changedFile", filePath);
      } else if (call.name === "apply_patch" && Array.isArray(args.edits)) {
        for (const edit of args.edits as Array<{ path?: unknown }>) {
          if (typeof edit?.path !== "string") continue;
          const filePath = normalizePath(edit.path);
          if (!changedPaths.has(filePath)) push("message_only", "changedFile", filePath);
        }
      } else if (call.name === "read_file" && typeof args.path === "string") {
        const filePath = normalizePath(args.path);
        if (!inspectedPaths.has(filePath)) push("message_only", "inspectedFile", filePath);
      }
    }
  }
  return divergences;
}

/** Token estimate of a message history using the chars/4 fallback. */
export function estimateHistoryTokens(messages: ChatMessage[]): number {
  let chars = 0;
  for (const message of messages) {
    chars += (message.content ?? "").length;
    for (const call of message.tool_calls ?? []) {
      chars += call.name.length + call.arguments.length;
    }
  }
  return Math.ceil(chars / 4);
}

interface ParsedCall {
  id: string;
  name: string;
  arguments: string;
}

function parseArgs(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(raw) as unknown;
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizePath(filePath: string): string {
  return filePath.replace(/\\/g, "/");
}

function testResultFromOutput(content: string): "pass" | "fail" | "error" {
  if (/^TIMEOUT\b/.test(content.trim())) return "error";
  return content.startsWith("ERROR:") ? "fail" : "pass";
}

function isTestCommand(command: string): boolean {
  return /\b(npm\s+(test|run\s+test)|npx\s+(tsx\s+--test|vitest|jest)|node\s+--test|tsx\s+--test|pytest|cargo\s+test|go\s+test|vitest|jest|mocha)\b/i
    .test(command);
}

/** Extracts new TaskState facts from history through the Updater (idempotent). */
async function extractFromHistory(messages: ChatMessage[], updater: TaskStateUpdater): Promise<void> {
  const state = updater.getState();
  const results = new Map<string, string>();
  const calls = new Map<string, ParsedCall>();
  for (const message of messages) {
    if (message.role === "tool" && message.tool_call_id) {
      results.set(message.tool_call_id, message.content ?? "");
    }
    for (const call of message.tool_calls ?? []) {
      if (call.id) calls.set(call.id, { id: call.id, name: call.name, arguments: call.arguments });
    }
  }

  for (const message of messages) {
    for (const call of message.tool_calls ?? []) {
      const args = parseArgs(call.arguments);
      if (!args) continue;
      const result = results.get(call.id);

      if (call.name === "update_task_state") {
        const op = args.operation;
        if (op === "add_decision" && typeof args.text === "string" && typeof args.reason === "string") {
          if (!state.decisions.some(d => d.text === args.text)) {
            await updater.addDecision(args.text, args.reason).catch(() => undefined);
          }
        } else if (op === "add_verified_fact" && typeof args.claim === "string" && typeof args.evidenceId === "string") {
          if (!state.verifiedFacts.some(f => f.claim === args.claim) &&
              updater.getEvidence().some(e => e.id === args.evidenceId)) {
            await updater.addVerifiedFact(args.claim, args.evidenceId).catch(() => undefined);
          }
        } else if (op === "mark_hypothesis" && typeof args.claim === "string" &&
                   (args.status === "open" || args.status === "rejected" || args.status === "confirmed")) {
          const existing = state.openHypotheses.find(h => h.claim === args.claim);
          if (!existing || existing.status !== args.status) {
            const rejectionReason = typeof args.rejectionReason === "string" ? args.rejectionReason : undefined;
            const test = typeof args.test === "string" ? args.test : undefined;
            await updater.markHypothesis(args.claim, args.status, rejectionReason, test).catch(() => undefined);
          }
        } else if (op === "add_failed_attempt" &&
                   typeof args.action === "string" && typeof args.approach === "string" &&
                   typeof args.reason === "string" && typeof args.lesson === "string") {
          const exists = state.failedAttempts.some(f =>
            f.action === args.action && f.approach === args.approach && f.reason === args.reason);
          if (!exists) {
            await updater.addFailedAttempt(args.action, args.approach, args.reason, args.lesson).catch(() => undefined);
          }
        }
        continue;
      }

      if (call.name === "read_file" && typeof args.path === "string" && result !== undefined && !result.startsWith("ERROR:")) {
        const filePath = normalizePath(args.path);
        if (!state.inspectedFiles.some(f => f.path === filePath)) {
          await updater.updateInspectedFile({ path: filePath, reason: "read_file", lastReadAt: Date.now() }).catch(() => undefined);
        }
        continue;
      }

      if (call.name === "write_file" && typeof args.path === "string" && result !== undefined && !result.startsWith("ERROR:")) {
        const filePath = normalizePath(args.path);
        if (!state.changedFiles.some(f => f.path === filePath)) {
          await updater.addChangedFile(filePath, "write_file").catch(() => undefined);
        }
        continue;
      }

      if (call.name === "apply_patch" && Array.isArray(args.edits) && result !== undefined && !result.startsWith("ERROR:")) {
        for (const edit of args.edits as Array<{ path?: unknown }>) {
          if (typeof edit?.path !== "string") continue;
          const filePath = normalizePath(edit.path);
          if (!state.changedFiles.some(f => f.path === filePath)) {
            await updater.addChangedFile(filePath, "apply_patch").catch(() => undefined);
          }
        }
        continue;
      }

      if (call.name === "run_command" && typeof args.command === "string" && result !== undefined && isTestCommand(args.command)) {
        const summary = result.trim().slice(0, 200);
        const status = testResultFromOutput(result);
        const exists = state.testResults.some(t => t.command === args.command && t.summary === summary);
        if (!exists) {
          await updater.addTestResult(args.command, status, summary).catch(() => undefined);
        }
      }

      if (result !== undefined && (result.startsWith("ERROR:") || /^TIMEOUT\b/.test(result.trim()))) {
        const approach = call.arguments.slice(0, 120);
        const reason = result.slice(0, 200);
        const exists = state.failedAttempts.some(f =>
          f.action === call.name && f.approach === approach && f.reason === reason);
        if (!exists) {
          await updater.addFailedAttempt(call.name, approach, reason, "Do not repeat the same call unchanged; adjust the approach.").catch(() => undefined);
        }
      }
    }
  }
}

function buildSummary(messages: ChatMessage[], reason: CompactionReason, state: TaskState): string {
  const lines: string[] = [
    "## Compaction summary",
    `Earlier history was replaced by a structured context pack (reason: ${reason}; ${messages.length} message(s) summarized).`
  ];
  if (state.decisions.length) {
    lines.push("", "### Decisions");
    for (const d of state.decisions) lines.push(`- ${d.text} (reason: ${d.reason})`);
  }
  if (state.verifiedFacts.length) {
    lines.push("", "### Verified facts");
    for (const f of state.verifiedFacts) lines.push(`- ${f.claim} [${f.evidenceId}]`);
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
    for (const t of state.testResults) lines.push(`- [${t.result}] ${t.command}: ${t.summary}`);
  }
  if (state.failedAttempts.length) {
    lines.push("", "### Failed attempts");
    for (const f of state.failedAttempts) lines.push(`- ${f.action} (${f.approach}): ${f.reason} — lesson: ${f.lesson}`);
  }
  if (state.inspectedFiles.length) {
    lines.push("", "### Inspected files");
    for (const f of state.inspectedFiles) {
      lines.push(`- ${f.path} [${f.relevance}]${f.finding ? `: ${f.finding}` : ""}`);
    }
  }
  if (state.changedFiles.length) {
    lines.push("", "### Changed files");
    for (const f of state.changedFiles) lines.push(`- ${f.path} (${f.reason})`);
  }
  return lines.join("\n");
}

function requiredAnchors(state: ReturnType<TaskStateUpdater["getState"]>): Array<{ label: string; value: string }> {
  const anchors: Array<{ label: string; value: string }> = [];
  for (const f of state.verifiedFacts) anchors.push({ label: "verifiedFact", value: f.claim });
  for (const d of state.decisions) anchors.push({ label: "decision", value: d.text });
  for (const c of state.acceptanceCriteria) {
    if (c.status === "open") anchors.push({ label: "openCriterion", value: c.statement });
  }
  for (const step of state.plan) {
    if (step.status === "in_progress") anchors.push({ label: "inProgressStep", value: step.description });
  }
  for (const h of state.openHypotheses) {
    if (h.status !== "rejected") continue;
    anchors.push({ label: "rejectedHypothesis", value: h.claim });
    if (h.rejectionReason) anchors.push({ label: "rejectedHypothesisReason", value: h.rejectionReason });
  }
  for (const t of state.testResults) {
    anchors.push({ label: "testCommand", value: t.command });
    if (t.summary) anchors.push({ label: "testResult", value: t.summary });
  }
  for (const f of state.changedFiles) anchors.push({ label: "changedFile", value: f.path });
  for (const f of state.failedAttempts) {
    if (f.lesson) anchors.push({ label: "failedAttemptLesson", value: f.lesson });
  }
  return anchors;
}

function describeDropped(messages: ChatMessage[]): unknown[] {
  return messages
    .filter(m => m.role !== "system")
    .map(m => ({
      role: m.role,
      chars: (m.content ?? "").length,
      ...(m.tool_calls?.length ? { toolCalls: m.tool_calls.map(c => c.name) } : {})
    }));
}

/**
 * Structured compaction: extracts state through the Updater, builds a
 * ContextPack with an L5 summary, then anchor-validates fail-closed. On
 * validation failure the original messages are returned unchanged.
 */
export async function compactHistory(messages: ChatMessage[], options: CompactHistoryOptions): Promise<CompactionResult> {
  const messagesBefore = messages.length;
  const updater = options.updater;
  await extractFromHistory(messages, updater);
  const state = updater.getState();
  const divergences = reconcileTaskState(state, messages);

  const marker = `[context compaction] Earlier history replaced by a structured context pack (reason: ${options.reason}; ${messages.length} message(s) summarized).`;
  const summary = buildSummary(messages, options.reason, state);
  const files: string[] = [];
  for (const file of state.inspectedFiles) {
    files.push(`- ${file.path} (${file.relevance})${file.finding ? `: ${file.finding}` : ""}`);
  }
  for (const file of state.changedFiles) {
    files.push(`- ${file.path} (changed: ${file.reason})`);
  }
  const recent = sanitizeRecentMessages(messages)
    .filter(m => m.role !== "system")
    .slice(-6);

  const pack = buildContextPack({
    goal: `${state.goal || options.task || "(unspecified)"}\n\n${marker}`,
    criteria: state.acceptanceCriteria,
    constraints: state.constraints,
    plan: state.plan,
    nextAction: state.nextAction,
    openQuestions: state.openQuestions,
    lessons: state.failedAttempts.map(f => f.lesson),
    repoMap: options.repoMap ?? "",
    files: files.join("\n"),
    recentMessages: recent,
    history: summary
  }, {
    maxTokens: options.maxTokens ?? DEFAULT_CONTEXT_MAX_TOKENS,
    layerBudgets: options.layerBudgets ?? DEFAULT_LAYER_BUDGETS
  });

  const contextText = [
    pack.L0_goal, pack.L1_plan, pack.L2_repoMap,
    pack.L3_files, pack.L4_recent, pack.L5_history
  ].join("\n");
  const missingAnchors = requiredAnchors(state)
    .filter(anchor => anchor.value.length > 0 && !contextText.includes(anchor.value))
    .map(anchor => `${anchor.label}: ${anchor.value}`);

  if (missingAnchors.length) {
    const error = `anchor validation failed: missing ${missingAnchors.length} anchor(s)`;
    await options.trace?.append("context.compacted", {
      reason: options.reason,
      applied: false,
      error,
      missingAnchors,
      messagesBefore,
      messagesAfter: messagesBefore,
      dropped: [],
      divergences
    });
    return {
      applied: false,
      messages: [...messages],
      dropped: [],
      messagesBefore,
      messagesAfter: messagesBefore,
      missingAnchors,
      divergences,
      error
    };
  }

  const formatted = formatAsMessages(pack);
  if (options.systemPrompt && formatted[0]?.role === "system") {
    formatted[0] = { role: "system", content: `${options.systemPrompt}\n\n${formatted[0].content ?? ""}` };
  }
  const dropped: unknown[] = [...describeDropped(messages), ...pack.dropped];
  await options.trace?.append("context.compacted", {
    reason: options.reason,
    applied: true,
    messagesBefore,
    messagesAfter: formatted.length,
    layers: contextPackLayerSizes(pack),
    kept: { messages: formatted.length },
    dropped,
    divergences
  });

  return {
    applied: true,
    messages: formatted,
    pack,
    dropped,
    messagesBefore,
    messagesAfter: formatted.length,
    missingAnchors: [],
    divergences
  };
}

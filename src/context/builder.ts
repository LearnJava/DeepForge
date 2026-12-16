import type { ChatMessage } from "../types.js";
import {
  applyLayerBudgets,
  DEFAULT_CONTEXT_MAX_TOKENS,
  DEFAULT_LAYER_BUDGETS,
  estimateTokens,
  type BudgetOptions
} from "./budgeter.js";
import type { ContextLayer, ContextPack, LayerBudgets } from "./types.js";

export interface ContextInput {
  goal: string;
  criteria?: Array<{ id?: string; statement: string; status: string }>;
  constraints?: string[];
  plan?: Array<{ id?: string; description: string; status: string }>;
  nextAction?: string;
  openQuestions?: string[];
  lessons?: string[];
  repoMap?: string;
  files?: string;
  /** Real recent messages (tool results) rendered as L4 and kept as real messages. */
  recentMessages?: ChatMessage[];
  history?: string;
}

export interface ContextBuildOptions extends BudgetOptions {
  maxTokens?: number;
  layerBudgets?: Partial<LayerBudgets>;
}

function renderL0(input: ContextInput): string {
  const lines = ["# Goal", input.goal || "(unspecified)"];
  if (input.criteria?.length) {
    lines.push("", "## Acceptance criteria");
    for (const c of input.criteria) lines.push(`- [${c.status}] ${c.statement}`);
  }
  if (input.constraints?.length) {
    lines.push("", "## Constraints");
    for (const c of input.constraints) lines.push(`- ${c}`);
  }
  return lines.join("\n");
}

function renderL1(input: ContextInput): string {
  const lines: string[] = [];
  if (input.plan?.length) {
    lines.push("## Plan");
    for (const step of input.plan) lines.push(`- [${step.status}] ${step.description}`);
  }
  if (input.nextAction) {
    if (lines.length) lines.push("");
    lines.push(`Next action: ${input.nextAction}`);
  }
  if (input.openQuestions?.length) {
    if (lines.length) lines.push("");
    lines.push("Open questions:");
    for (const q of input.openQuestions) lines.push(`- ${q}`);
  }
  if (input.lessons?.length) {
    if (lines.length) lines.push("");
    lines.push("Lessons:");
    for (const lesson of input.lessons) lines.push(`- ${lesson}`);
  }
  return lines.join("\n");
}

function renderRecent(messages: ChatMessage[] | undefined): string {
  if (!messages?.length) return "";
  return sanitizeRecentMessages(messages)
    .map(m => `[${m.role}] ${m.content ?? ""}`.trimEnd())
    .join("\n");
}

/** Drops orphan tool messages and incomplete assistant tool-call groups. */
export function sanitizeRecentMessages(messages: ChatMessage[]): ChatMessage[] {
  const out: ChatMessage[] = [];
  for (let i = 0; i < messages.length; i++) {
    const message = messages[i]!;
    if (message.role === "system") continue;
    if (message.role === "tool") continue;
    if (message.role === "assistant" && message.tool_calls?.length) {
      const ids = new Set(message.tool_calls.map(c => c.id));
      const tools: ChatMessage[] = [];
      let j = i + 1;
      while (j < messages.length && messages[j]!.role === "tool") {
        const toolMsg = messages[j]!;
        if (ids.has(toolMsg.tool_call_id ?? "")) tools.push(toolMsg);
        j++;
      }
      const answered = new Set(tools.map(t => t.tool_call_id));
      if ([...ids].every(id => answered.has(id))) out.push(message, ...tools);
      i = j - 1;
      continue;
    }
    out.push(message);
  }
  return out;
}

export function buildContextPack(input: ContextInput, options: ContextBuildOptions = {}): ContextPack {
  const raw: Record<ContextLayer, string> = {
    L0: renderL0(input),
    L1: renderL1(input),
    L2: input.repoMap ?? "",
    L3: input.files ?? "",
    L4: renderRecent(input.recentMessages),
    L5: input.history ?? ""
  };
  const applied = applyLayerBudgets(raw, {
    maxTokens: options.maxTokens ?? DEFAULT_CONTEXT_MAX_TOKENS,
    layerBudgets: options.layerBudgets ?? DEFAULT_LAYER_BUDGETS,
    ...(options.warnings ? { warnings: options.warnings } : {})
  });
  const { L0, L1, L2, L3, L4, L5 } = applied.layers;
  return {
    L0_goal: L0,
    L1_plan: L1,
    L2_repoMap: L2,
    L3_files: L3,
    L4_recent: L4,
    L5_history: L5,
    totalEstimatedTokens: applied.totalEstimatedTokens,
    dropped: applied.dropped
  };
}

/**
 * L0 -> system; L1-L3,L5 -> one user block; L4 -> real recent messages.
 * Orphan tool messages / incomplete tool-call groups are dropped so the
 * provider never receives broken tool pairing.
 */
export function formatAsMessages(pack: ContextPack, recentMessages: ChatMessage[] = []): ChatMessage[] {
  const messages: ChatMessage[] = [];
  messages.push({ role: "system", content: pack.L0_goal || "# Goal\n(unspecified)" });

  const blockParts: string[] = [];
  if (pack.L1_plan) blockParts.push(`## Plan\n${pack.L1_plan}`);
  if (pack.L2_repoMap) blockParts.push(`## Repository map\n${pack.L2_repoMap}`);
  if (pack.L3_files) blockParts.push(`## Files\n${pack.L3_files}`);
  if (pack.L5_history) blockParts.push(`## History\n${pack.L5_history}`);
  if (blockParts.length) {
    messages.push({ role: "user", content: blockParts.join("\n\n") });
  }

  const recent = sanitizeRecentMessages(recentMessages);
  if (recent.length) {
    messages.push(...recent);
  } else if (pack.L4_recent) {
    messages.push({ role: "user", content: `## Recent tool results\n${pack.L4_recent}` });
  }
  return messages;
}

export function contextPackLayerSizes(pack: ContextPack): Record<ContextLayer, number> {
  return {
    L0: estimateTokens(pack.L0_goal),
    L1: estimateTokens(pack.L1_plan),
    L2: estimateTokens(pack.L2_repoMap),
    L3: estimateTokens(pack.L3_files),
    L4: estimateTokens(pack.L4_recent),
    L5: estimateTokens(pack.L5_history)
  };
}

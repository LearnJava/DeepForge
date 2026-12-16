import type { TaskStateUpdater } from "./task/updater.js";

export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: Role;
  content: string | null;
  /**
   * DeepSeek thinking-mode chain-of-thought. Required to be sent back on every
   * subsequent request when the request carries `tools` (API returns 400 otherwise).
   * Only meaningful on assistant messages.
   */
  reasoning_content?: string;
  tool_call_id?: string;
  tool_calls?: ToolCall[];
  name?: string;
}

export interface Usage {
  promptTokens?: number;
  completionTokens?: number;
  cachedPromptTokens?: number;
  reasoningTokens?: number;
  raw?: unknown;
}

export interface CompletionResult {
  message: ChatMessage;
  usage?: Usage;
  model: string;
  finishReason?: string;
  latencyMs: number;
}

export interface CompletionRequest {
  model: string;
  messages: ChatMessage[];
  tools?: ToolDefinition[];
  maxTokens?: number;
  temperature?: number;
  /** Merged with the provider-internal timeout; aborts the HTTP request. */
  signal?: AbortSignal;
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export type PermissionCategory = "read" | "write" | "execute" | "destructive" | "network";
export type PermissionPolicy = "deny" | "ask" | "allow" | "session";

export type AgentStatus =
  | "completed"
  | "failed"
  | "cancelled"
  | "budget_exceeded"
  | "max_turns_reached"
  | "awaiting_approval"
  | "not_completed"
  | "stalled";

export interface AgentEvent {
  type: "llm_request" | "llm_response" | "tool_call" | "tool_result" | "turn_start" | "turn_end";
  data?: Record<string, unknown>;
}

export interface AgentResult {
  status: AgentStatus;
  answer: string;
  sessionId: string;
  turnsUsed: number;
  toolCallsUsed: number;
}

export interface Budget {
  maxCostUsd?: number;
  maxTotalTokens?: number;
  maxRequests?: number;
  /** Refuse a USD limit without a usable price schedule (doctor, default true). */
  requirePriceForUsd?: boolean;
}

/** Budget snapshot for one session. Unknown cost is null, never 0 (ADR-008). */
export interface BudgetReport {
  requestsUsed: number;
  tokensUsed: number;
  costUsd: number | null;
  costTracking: "known" | "unknown";
  warnings: string[];
}

export type ApprovalAnswer = "allow" | "session" | "deny";

export interface ToolContext {
  workspace: string;
  /**
   * Called by the permission gate (runtime) when policy requires confirmation.
   * Returns the user's choice; "session" grants this tool for the session.
   */
  approve: (description: string) => Promise<ApprovalAnswer>;
  maxOutputChars: number;
  maxFileBytes?: number;
  maxCommandSeconds?: number;
  /** Aborted on Ctrl+C; tools that spawn processes should observe it. */
  signal?: AbortSignal;
  /** Current session id, set by the runtime. */
  sessionId?: string;
  /** Session TaskState updater, set by the runtime (session-internal tools). */
  taskStateUpdater?: TaskStateUpdater;
}

export interface ToolResult {
  ok: boolean;
  output: string;
  error?: string;
}

export interface Tool {
  definition: ToolDefinition;
  /** Default permission category; the runtime gate decides ask/allow/deny. */
  category: PermissionCategory;
  /** Per-invocation category override (e.g. run_command escalating to destructive). */
  categoryFor?(args: unknown): PermissionCategory;
  /** Short human description used in the approval prompt. */
  summarize?(args: unknown): string;
  /** Optional preview shown to the user before approval (diff, command line). */
  preview?(args: unknown, context: ToolContext): Promise<string | undefined>;
  execute(args: unknown, context: ToolContext): Promise<ToolResult>;
}

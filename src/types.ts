export type Role = "system" | "user" | "assistant" | "tool";

export interface ToolCall {
  id: string;
  name: string;
  arguments: string;
}

export interface ChatMessage {
  role: Role;
  content: string | null;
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
}

export interface ToolDefinition {
  type: "function";
  function: {
    name: string;
    description: string;
    parameters: Record<string, unknown>;
  };
}

export interface ToolContext {
  workspace: string;
  approve: (description: string) => Promise<boolean>;
  maxOutputChars: number;
}

export interface ToolResult {
  ok: boolean;
  output: string;
  error?: string;
}

export interface Tool {
  definition: ToolDefinition;
  requiresApproval: boolean;
  execute(args: unknown, context: ToolContext): Promise<ToolResult>;
}

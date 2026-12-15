import type { ChatMessage, CompletionRequest, CompletionResult, ToolCall, Usage } from "../types.js";

function toApiMessage(message: ChatMessage): Record<string, unknown> {
  const api: Record<string, unknown> = { role: message.role, content: message.content };
  if (message.tool_call_id) api.tool_call_id = message.tool_call_id;
  if (message.tool_calls?.length) {
    api.tool_calls = message.tool_calls.map(call => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments }
    }));
  }
  return api;
}

interface ProviderResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      role?: string;
      content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
      reasoning_content?: string;
    };
  }>;
  usage?: {
    prompt_tokens?: number;
    completion_tokens?: number;
    prompt_cache_hit_tokens?: number;
    prompt_cache_miss_tokens?: number;
    completion_tokens_details?: { reasoning_tokens?: number };
    [key: string]: unknown;
  };
}

export class DeepSeekProvider {
  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly timeoutMs: number
  ) {}

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    if (!this.apiKey) throw new Error("DEEPSEEK_API_KEY is missing. Set it in .env.");
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(), this.timeoutMs);
    const started = Date.now();

    try {
      const body: Record<string, unknown> = {
        model: request.model,
        messages: request.messages.map(toApiMessage),
        max_tokens: request.maxTokens ?? 8192
      };
      if (request.tools?.length) body.tools = request.tools;

      const response = await fetch(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json"
        },
        body: JSON.stringify(body),
        signal: controller.signal
      });

      const rawText = await response.text();
      if (!response.ok) {
        throw new Error(`DeepSeek API ${response.status}: ${rawText.slice(0, 3000)}`);
      }

      let data: ProviderResponse;
      try {
        data = JSON.parse(rawText) as ProviderResponse;
      } catch {
        throw new Error("DeepSeek returned invalid JSON.");
      }

      const choice = data.choices?.[0];
      const providerMessage = choice?.message;
      if (!providerMessage) throw new Error("DeepSeek response has no assistant message.");

      const calls: ToolCall[] = (providerMessage.tool_calls ?? []).map((call, index) => ({
        id: call.id ?? `missing-id-${index}`,
        name: call.function?.name ?? "",
        arguments: call.function?.arguments ?? "{}"
      }));

      const message: ChatMessage = {
        role: "assistant",
        content: providerMessage.content ?? null,
        ...(calls.length ? { tool_calls: calls } : {})
      };

      // Preserve provider-specific reasoning data in raw metadata for diagnostics.
      // Conversation replay support for reasoning_content must be verified against
      // the selected DeepSeek endpoint/model before enabling reasoning-mode sessions.
      const usage: Usage | undefined = data.usage ? {
        ...(typeof data.usage.prompt_tokens === "number" ? { promptTokens: data.usage.prompt_tokens } : {}),
        ...(typeof data.usage.completion_tokens === "number" ? { completionTokens: data.usage.completion_tokens } : {}),
        ...(typeof data.usage.prompt_cache_hit_tokens === "number" ? { cachedPromptTokens: data.usage.prompt_cache_hit_tokens } : {}),
        ...(typeof data.usage.completion_tokens_details?.reasoning_tokens === "number"
          ? { reasoningTokens: data.usage.completion_tokens_details.reasoning_tokens } : {}),
        raw: data.usage
      } : undefined;

      return {
        message,
        ...(usage ? { usage } : {}),
        model: data.model ?? request.model,
        ...(choice.finish_reason ? { finishReason: choice.finish_reason } : {}),
        latencyMs: Date.now() - started
      };
    } finally {
      clearTimeout(timeout);
    }
  }
}

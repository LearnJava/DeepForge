import type {
  ChatMessage,
  CompletionRequest,
  CompletionResult,
  ToolCall,
  Usage
} from "../types.js";

export interface ProviderFetch {
  (input: string, init?: RequestInit): Promise<Response>;
}

export class ProviderError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly retryable = false
  ) {
    super(message);
    this.name = "ProviderError";
  }
}

interface ProviderResponse {
  model?: string;
  choices?: Array<{
    finish_reason?: string | null;
    message?: {
      role?: string;
      content?: string | null;
      reasoning_content?: string | null;
      tool_calls?: Array<{
        id?: string;
        type?: string;
        function?: { name?: string; arguments?: string };
      }>;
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

/**
 * Serializes the internal ChatMessage into the OpenAI-compatible wire format.
 * - assistant tool_calls need {id, type:"function", function:{name, arguments}}
 * - reasoning_content must be echoed back whenever the request carries tools
 *   (DeepSeek thinking mode returns 400 otherwise)
 * - tool result messages need tool_call_id
 */
export function toApiMessage(message: ChatMessage): Record<string, unknown> {
  const api: Record<string, unknown> = { role: message.role };
  if (message.content !== null && message.content !== undefined) api.content = message.content;
  else if (message.role === "assistant") api.content = null;
  if (message.role === "assistant" && message.reasoning_content) {
    api.reasoning_content = message.reasoning_content;
  }
  if (message.tool_call_id) api.tool_call_id = message.tool_call_id;
  if (message.name) api.name = message.name;
  if (message.tool_calls?.length) {
    api.tool_calls = message.tool_calls.map(call => ({
      id: call.id,
      type: "function",
      function: { name: call.name, arguments: call.arguments }
    }));
  }
  return api;
}

const RETRYABLE_STATUS = new Set([408, 409, 425, 429, 500, 502, 503, 504]);
const MAX_RETRIES = 3;

export class DeepSeekProvider {
  private readonly fetchImpl: ProviderFetch;

  constructor(
    private readonly apiKey: string,
    private readonly baseUrl: string,
    private readonly timeoutMs: number,
    fetchImpl?: ProviderFetch,
    private readonly maxRetries = MAX_RETRIES
  ) {
    this.fetchImpl = fetchImpl ?? ((input, init) => fetch(input, init));
  }

  async complete(request: CompletionRequest): Promise<CompletionResult> {
    if (!this.apiKey) throw new ProviderError("DEEPSEEK_API_KEY is missing. Set it in .env.");

    const body: Record<string, unknown> = {
      model: request.model,
      messages: request.messages.map(toApiMessage),
      max_tokens: request.maxTokens ?? 8192
    };
    if (request.tools?.length) body.tools = request.tools;

    const payload = JSON.stringify(body);
    let lastError: unknown;

    for (let attempt = 0; attempt <= this.maxRetries; attempt++) {
      if (request.signal?.aborted) throw new ProviderError("Request cancelled.", undefined, false);
      if (attempt > 0) {
        // Exponential backoff with jitter: 0.5s, 1s, 2s, ... capped at 8s.
        const delay = Math.min(8000, 500 * 2 ** (attempt - 1)) * (0.5 + Math.random());
        await sleep(delay, request.signal);
      }
      try {
        return await this.attempt(request, payload);
      } catch (error) {
        lastError = error;
        const retryable = error instanceof ProviderError && error.retryable;
        if (!retryable || attempt === this.maxRetries) throw error;
      }
    }
    throw lastError;
  }

  private async attempt(request: CompletionRequest, payload: string): Promise<CompletionResult> {
    const controller = new AbortController();
    const timeout = setTimeout(() => controller.abort(new Error("timeout")), this.timeoutMs);
    const onExternalAbort = () => controller.abort(request.signal?.reason);
    request.signal?.addEventListener("abort", onExternalAbort, { once: true });
    const started = Date.now();

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}/chat/completions`, {
        method: "POST",
        headers: {
          "Authorization": `Bearer ${this.apiKey}`,
          "Content-Type": "application/json"
        },
        body: payload,
        signal: controller.signal
      });
    } catch (error) {
      if (request.signal?.aborted) throw new ProviderError("Request cancelled.");
      const isTimeout = controller.signal.aborted;
      throw new ProviderError(
        isTimeout ? `DeepSeek request timed out after ${this.timeoutMs}ms.` : `Network error: ${String(error)}`,
        undefined,
        !isTimeout // network errors are retryable; timeouts are not (request may have been processed)
      );
    } finally {
      clearTimeout(timeout);
      request.signal?.removeEventListener("abort", onExternalAbort);
    }

    const rawText = await response.text();
    if (!response.ok) {
      const retryable = RETRYABLE_STATUS.has(response.status);
      throw new ProviderError(
        `DeepSeek API ${response.status}: ${rawText.slice(0, 2000)}`,
        response.status,
        retryable
      );
    }

    let data: ProviderResponse;
    try {
      data = JSON.parse(rawText) as ProviderResponse;
    } catch {
      throw new ProviderError("DeepSeek returned invalid JSON.", response.status, true);
    }

    const choice = data.choices?.[0];
    const providerMessage = choice?.message;
    if (!providerMessage) {
      throw new ProviderError("DeepSeek response has no assistant message.", response.status, true);
    }

    const calls: ToolCall[] = (providerMessage.tool_calls ?? []).map((call, index) => ({
      id: call.id ?? `missing-id-${index}`,
      name: call.function?.name ?? "",
      arguments: call.function?.arguments ?? "{}"
    }));

    const message: ChatMessage = {
      role: "assistant",
      content: providerMessage.content ?? null,
      ...(providerMessage.reasoning_content ? { reasoning_content: providerMessage.reasoning_content } : {}),
      ...(calls.length ? { tool_calls: calls } : {})
    };

    const usage: Usage | undefined = data.usage ? {
      ...(typeof data.usage.prompt_tokens === "number" ? { promptTokens: data.usage.prompt_tokens } : {}),
      ...(typeof data.usage.completion_tokens === "number" ? { completionTokens: data.usage.completion_tokens } : {}),
      ...(typeof data.usage.prompt_cache_hit_tokens === "number" ? { cachedPromptTokens: data.usage.prompt_cache_hit_tokens } : {}),
      ...(typeof data.usage.completion_tokens_details?.reasoning_tokens === "number"
        ? { reasoningTokens: data.usage.completion_tokens_details.reasoning_tokens } : {}),
      raw: data.usage
    } : undefined;

    const knownFinish = new Set(["stop", "tool_calls", "length", "content_filter"]);
    const finishReason = choice.finish_reason ?? undefined;
    if (finishReason && !knownFinish.has(finishReason)) {
      // Unexpected finish reasons are surfaced but not fatal.
      console.error(`DeepForge warning: unexpected finish_reason "${finishReason}"`);
    }

    return {
      message,
      ...(usage ? { usage } : {}),
      model: data.model ?? request.model,
      ...(finishReason ? { finishReason } : {}),
      latencyMs: Date.now() - started
    };
  }
}

function sleep(ms: number, signal?: AbortSignal): Promise<void> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(resolve, ms);
    signal?.addEventListener("abort", () => {
      clearTimeout(timer);
      reject(new ProviderError("Request cancelled."));
    }, { once: true });
  });
}

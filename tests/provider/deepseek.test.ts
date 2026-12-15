import { test } from "node:test";
import assert from "node:assert/strict";
import { DeepSeekProvider, toApiMessage, ProviderError } from "../../src/provider/deepseek.js";
import type { CompletionRequest } from "../../src/types.js";

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" }
  });
}

function okCompletion(content = "done") {
  return {
    model: "deepseek-flash",
    choices: [{ finish_reason: "stop", message: { role: "assistant", content } }],
    usage: { prompt_tokens: 10, completion_tokens: 5, prompt_cache_hit_tokens: 4 }
  };
}

const baseReq: CompletionRequest = {
  model: "deepseek-flash",
  messages: [{ role: "user", content: "hi" }],
  maxTokens: 100
};

test("serializes tool_calls with type:function envelope", async () => {
  let captured = "";
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    captured = String(init?.body);
    return jsonResponse(okCompletion());
  };
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl);
  await provider.complete({
    ...baseReq,
    messages: [
      { role: "system", content: "sys" },
      { role: "assistant", content: null, tool_calls: [{ id: "c1", name: "read_file", arguments: "{\"path\":\"a.ts\"}" }] },
      { role: "tool", tool_call_id: "c1", content: "file body" }
    ]
  });
  const body = JSON.parse(captured);
  const assistant = body.messages[1];
  assert.equal(assistant.tool_calls[0].type, "function");
  assert.equal(assistant.tool_calls[0].function.name, "read_file");
  assert.equal(body.messages[2].tool_call_id, "c1");
});

test("echoes reasoning_content back on assistant messages", async () => {
  let captured = "";
  const fetchImpl = async (_url: string, init?: RequestInit) => {
    captured = String(init?.body);
    return jsonResponse(okCompletion());
  };
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl);
  await provider.complete({
    ...baseReq,
    messages: [
      { role: "assistant", content: "thinking out loud", reasoning_content: "chain...", tool_calls: [{ id: "c1", name: "t", arguments: "{}" }] },
      { role: "tool", tool_call_id: "c1", content: "res" }
    ]
  });
  const body = JSON.parse(captured);
  assert.equal(body.messages[0].reasoning_content, "chain...");
});

test("parses tool_calls and reasoning_content from response", async () => {
  const fetchImpl = async () => jsonResponse({
    model: "deepseek-flash",
    choices: [{
      finish_reason: "tool_calls",
      message: {
        role: "assistant",
        content: null,
        reasoning_content: "why",
        tool_calls: [{ id: "x", type: "function", function: { name: "list_files", arguments: "{}" } }]
      }
    }],
    usage: { prompt_tokens: 1, completion_tokens: 2 }
  });
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl);
  const result = await provider.complete(baseReq);
  assert.equal(result.message.tool_calls?.[0]?.name, "list_files");
  assert.equal(result.message.reasoning_content, "why");
  assert.equal(result.usage?.promptTokens, 1);
  assert.equal(result.finishReason, "tool_calls");
});

test("retries on 429 then succeeds", async () => {
  let calls = 0;
  const fetchImpl = async () => {
    calls++;
    if (calls === 1) return jsonResponse({ error: "rate limited" }, 429);
    return jsonResponse(okCompletion());
  };
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl);
  const result = await provider.complete(baseReq);
  assert.equal(calls, 2);
  assert.equal(result.message.content, "done");
});

test("does not retry on 400", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return jsonResponse({ error: "bad request" }, 400); };
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl);
  await assert.rejects(() => provider.complete(baseReq), (e: unknown) => e instanceof ProviderError && e.status === 400);
  assert.equal(calls, 1);
});

test("gives up after max retries on persistent 500", async () => {
  let calls = 0;
  const fetchImpl = async () => { calls++; return jsonResponse({ error: "boom" }, 500); };
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl, 2);
  await assert.rejects(() => provider.complete(baseReq));
  assert.equal(calls, 3); // initial + 2 retries
});

test("throws on malformed JSON response", async () => {
  const fetchImpl = async () => new Response("not json{{{", { status: 200 });
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl, 0);
  await assert.rejects(() => provider.complete(baseReq), /invalid JSON/i);
});

test("throws when response has no assistant message", async () => {
  const fetchImpl = async () => jsonResponse({ choices: [] });
  const provider = new DeepSeekProvider("k", "https://api.test", 5000, fetchImpl, 0);
  await assert.rejects(() => provider.complete(baseReq), /no assistant message/i);
});

test("toApiMessage omits reasoning_content on non-assistant roles", () => {
  const api = toApiMessage({ role: "tool", tool_call_id: "c", content: "x", reasoning_content: "should not appear" });
  assert.equal(api.reasoning_content, undefined);
});

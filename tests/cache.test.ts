import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { DEFAULT_CACHE_TTL_MS, isCacheableTool, MultiLevelCache } from "../src/memory/cache.js";
import { loadConfig } from "../src/config.js";
import { createDefaultTools } from "../src/tools/index.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import type { Tool } from "../src/types.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("invalidate on hash change", () => {
  const cache = new MultiLevelCache();
  cache.set("file", "a.ts", "v1", "h1");
  assert.equal(cache.get("file", "a.ts", "h1"), "v1");
  assert.equal(cache.get("file", "a.ts", "h2"), undefined);
  // The stale entry was evicted, so even the old hash must miss now.
  assert.equal(cache.get("file", "a.ts", "h1"), undefined);
  assert.equal(cache.stats().invalidations, 1);

  cache.set("tool", "search", "result", "w1");
  cache.invalidate("tool");
  assert.equal(cache.get("tool", "search", "w1"), undefined);
  assert.equal(cache.stats().byLevel.tool.misses, 1);
});

test("never caches writes", async () => {
  assert.equal(isCacheableTool("read", "read_file"), true);
  assert.equal(isCacheableTool("write", "write_file"), false);
  assert.equal(isCacheableTool("execute", "run_command"), false);
  assert.equal(isCacheableTool("network", "fetch"), false);
  assert.equal(isCacheableTool("destructive", "delete"), false);
  assert.equal(isCacheableTool("read", "update_task_state"), false);

  let executions = 0;
  const writer: Tool = {
    category: "write",
    definition: {
      type: "function",
      function: { name: "write_file", description: "write", parameters: { type: "object", properties: {}, additionalProperties: false } }
    },
    execute: async () => {
      executions++;
      return { ok: true, output: `written ${executions}` };
    }
  };
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "w1", name: "write_file", arguments: "{}" }]),
    toolCallResult([{ id: "w2", name: "write_file", arguments: "{}" }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: await tempWorkspace(),
    tools: [writer],
    cache: { enabled: true }
  });
  const result = await agent.run("write twice", "cache-no-writes");
  assert.equal(result.status, "completed");
  assert.equal(executions, 2);
  assert.equal(agent.getCacheStats()!.byLevel.tool.sets, 0);
});

test("stale cache must miss after edit", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", "v1\n");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c3", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createDefaultTools(),
    traceEnabled: true,
    cache: { enabled: true }
  });
  const originalComplete = provider.complete.bind(provider);
  provider.complete = async request => {
    const toolResults = request.messages.filter(m => m.role === "tool").length;
    if (toolResults === 2) await write(ws, "src/a.ts", "v2\n");
    return originalComplete(request);
  };
  const result = await agent.run("read twice, edit, read", "cache-stale");
  assert.equal(result.status, "completed");
  const toolMessages = provider.requests[3]!.messages.filter(m => m.role === "tool");
  assert.equal(toolMessages.length, 3);
  assert.match(toolMessages[0]!.content ?? "", /v1/);
  // Cache hit on unchanged inspected file is served as an explicit Not re-read
  // notice (Stage 5 P4.3), not a duplicate content body.
  assert.match(toolMessages[1]!.content ?? "", /Not re-read: src\/a\.ts/);
  assert.match(toolMessages[2]!.content ?? "", /v2/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("cache-stale", "trace.jsonl"));
  const hits = events.filter(e => e.type === "cache.hit" && e.payload.level === "file");
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.payload.path, "src/a.ts");
  const stats = agent.getCacheStats()!;
  assert.equal(stats.byLevel.file.hits, 1);
  assert.ok(stats.byLevel.file.misses >= 2);
  assert.equal(stats.byLevel.file.sets, 2);
});

test("stats collected", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", "export const x = 1;\n");
  let calls = 0;
  const search: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "search_text",
        description: "search",
        parameters: { type: "object", properties: { query: { type: "string" } }, additionalProperties: false }
      }
    },
    execute: async () => {
      calls++;
      return { ok: true, output: `match ${calls}` };
    }
  };
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "s1", name: "search_text", arguments: JSON.stringify({ query: "x" }) }]),
    toolCallResult([{ id: "s2", name: "search_text", arguments: JSON.stringify({ query: "x" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: [search],
    traceEnabled: true,
    cache: { enabled: true }
  });
  const result = await agent.run("search twice", "cache-stats");
  assert.equal(result.status, "completed");
  assert.equal(calls, 1);
  const stats = agent.getCacheStats()!;
  assert.equal(stats.byLevel.tool.hits, 1);
  assert.equal(stats.byLevel.tool.misses, 1);
  assert.equal(stats.byLevel.tool.sets, 1);
  assert.equal(stats.byLevel.context.misses, 1);
  assert.equal(stats.byLevel.context.sets, 1);
  assert.ok(stats.hits >= 1 && stats.misses >= 2 && stats.sets >= 2);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("cache-stats", "trace.jsonl"));
  assert.ok(events.some(e => e.type === "cache.hit" && e.payload.level === "tool"));
});

test("cache entries expire after ttl", () => {
  let now = 1_000;
  const cache = new MultiLevelCache({ ttlMs: 100, now: () => now });
  cache.set("context", "pack", "value", "h1");
  assert.equal(cache.get("context", "pack", "h1"), "value");
  now += 101;
  assert.equal(cache.get("context", "pack", "h1"), undefined);
  assert.equal(cache.stats().evictions, 1);
});

test("cache config defaults and env override", async () => {
  const savedEnabled = process.env.DEEPFORGE_CACHE_ENABLED;
  const savedTtl = process.env.DEEPFORGE_CACHE_TTL_MS;
  try {
    delete process.env.DEEPFORGE_CACHE_ENABLED;
    delete process.env.DEEPFORGE_CACHE_TTL_MS;
    const ws = await tempWorkspace();
    assert.deepEqual(loadConfig(ws).cache, { enabled: true, ttlMs: DEFAULT_CACHE_TTL_MS });
    process.env.DEEPFORGE_CACHE_ENABLED = "false";
    process.env.DEEPFORGE_CACHE_TTL_MS = "1234";
    assert.deepEqual(loadConfig(ws).cache, { enabled: false, ttlMs: 1234 });
  } finally {
    if (savedEnabled === undefined) delete process.env.DEEPFORGE_CACHE_ENABLED;
    else process.env.DEEPFORGE_CACHE_ENABLED = savedEnabled;
    if (savedTtl === undefined) delete process.env.DEEPFORGE_CACHE_TTL_MS;
    else process.env.DEEPFORGE_CACHE_TTL_MS = savedTtl;
  }
});

import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { FileCache, hashContent } from "../src/context/file-cache.js";
import { createDefaultTools } from "../src/tools/index.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("hit on unchanged hash", async () => {
  const cache = new FileCache();
  const first = cache.set("/ws/a.ts", "export const x = 1;\n", "a.ts");
  assert.equal(cache.get("/ws/a.ts", first.hash)?.content, "export const x = 1;\n");

  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", "export const x = 1;\n");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run("read the file twice", "cache-hit");
  assert.equal(result.status, "completed");
  const toolMessages = provider.requests[2]!.messages.filter(m => m.role === "tool");
  assert.equal(toolMessages.length, 2);
  // Unchanged inspected file is not re-read: explicit notice instead of a
  // duplicate copy of the content (which the repeated-actions metric counted).
  assert.notEqual(toolMessages[1]!.content, toolMessages[0]!.content);
  assert.match(toolMessages[1]!.content ?? "", /Not re-read: src\/a\.ts/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("cache-hit", "trace.jsonl"));
  const hits = events.filter(e => e.type === "file.cache_hit");
  assert.equal(hits.length, 1);
  assert.equal(hits[0]!.payload.path, "src/a.ts");
  assert.equal(hits[0]!.payload.progress, false);
});

test("invalidate on write", async () => {
  const cache = new FileCache();
  cache.set("/ws/a.ts", "old");
  cache.invalidate("/ws/a.ts");
  assert.equal(cache.get("/ws/a.ts", hashContent("old")), undefined);

  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", "export const x = 1;\n");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c2", name: "write_file", arguments: JSON.stringify({ path: "src/a.ts", content: "export const x = 2;\n" }) }]),
    toolCallResult([{ id: "c3", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run("edit then re-read", "cache-invalidate");
  assert.equal(result.status, "completed");
  const toolMessages = provider.requests[3]!.messages.filter(m => m.role === "tool");
  assert.match(toolMessages[2]!.content ?? "", /export const x = 2;/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("cache-invalidate", "trace.jsonl"));
  assert.equal(events.filter(e => e.type === "file.cache_hit").length, 0);
});

test("miss on changed hash", async () => {
  const cache = new FileCache();
  const entry = cache.set("/ws/a.ts", "v1");
  assert.equal(cache.get("/ws/a.ts", hashContent("v2")), undefined);
  assert.equal(cache.get("/ws/a.ts", entry.hash)?.content, "v1");

  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", "v1\n");
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  let changed = false;
  const originalComplete = provider.complete.bind(provider);
  provider.complete = async request => {
    if (!changed && request.messages.some(m => m.role === "tool")) {
      changed = true;
      await write(ws, "src/a.ts", "v2\n");
    }
    return originalComplete(request);
  };
  const result = await agent.run("read changed file twice", "cache-miss");
  assert.equal(result.status, "completed");
  const toolMessages = provider.requests[2]!.messages.filter(m => m.role === "tool");
  assert.match(toolMessages[1]!.content ?? "", /v2/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath("cache-miss", "trace.jsonl"));
  assert.equal(events.filter(e => e.type === "file.cache_hit").length, 0);
});

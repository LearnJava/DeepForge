import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { FileCache, hashContent } from "../src/context/file-cache.js";
import { createSymbolIndex } from "../src/intelligence/symbols.js";
import { createToolSelector } from "../src/intelligence/tool-selector.js";
import { createDefaultTools } from "../src/tools/index.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("shouldReread blocks unchanged", async () => {
  const cache = new FileCache();
  const content = "export function run() { return 1; }\n";
  const entry = cache.set("/ws/src/a.ts", content, "a.ts");
  const selector = createToolSelector({ fileCache: cache });

  assert.equal(selector.shouldReread("/ws/src/a.ts", entry.hash), false);
  assert.equal(selector.shouldReread("/ws/src/a.ts", hashContent("changed")), true);
  assert.equal(selector.shouldReread("/ws/src/b.ts", entry.hash), true);

  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", content);
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "src/a.ts" }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run("read twice", "selector-reread");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("selector-reread", "trace.jsonl"));
  const hit = events.find(e => e.type === "file.cache_hit");
  assert.ok(hit, "expected file.cache_hit trace");
  assert.equal(hit!.payload.blocked, true);
  assert.equal(hit!.payload.decision, "shouldReread");
});

test("selects narrowest sufficient", async () => {
  const cache = new FileCache();
  const symbolIndex = createSymbolIndex();
  const selector = createToolSelector({ fileCache: cache, symbolIndex });

  assert.equal(selector.select({ query: "needle", path: "src" }).tool, "search_text");
  assert.equal(selector.select({ directory: "." }).tool, "list_files");

  const entry = cache.set("/ws/src/a.ts", "line one\nline two\n", "a.ts: 2 line(s)");
  const summary = selector.select({ path: "/ws/src/a.ts", hash: entry.hash });
  assert.equal(summary.scope, "summary");
  assert.equal(summary.tool, "read_file");
  assert.match(summary.summary ?? "", /a\.ts/);

  const full = selector.select({ path: "/ws/src/a.ts", full: true });
  assert.equal(full.scope, "full");
  assert.equal(full.tool, "read_file");

  assert.equal(selector.canAutoRetry("read_file", "read"), true);
  assert.equal(selector.canAutoRetry("search_text", "read"), true);
  assert.equal(selector.canAutoRetry("write_file", "write"), false);
  assert.equal(selector.canAutoRetry("run_command", "execute"), false);
  assert.equal(selector.canAutoRetry("run_command", "read"), false);
});

test("uses symbol over full file when possible", async () => {
  const ws = await tempWorkspace();
  const lines = ["import { x } from './b.js';", ""];
  lines.push("export function run() {", "  return x;", "}");
  for (let i = 0; i < 100; i++) lines.push(`// filler ${i}`);
  await write(ws, "src/a.ts", lines.join("\n") + "\n");

  const symbolIndex = createSymbolIndex();
  await symbolIndex.build(ws);
  const selector = createToolSelector({ symbolIndex });
  const selection = selector.select({ path: "src/a.ts", symbol: "run" });
  assert.equal(selection.scope, "symbol");
  assert.equal(selection.tool, "read_file");
  assert.equal(selection.args.offset, 3);
  assert.equal(selection.args.limit, 80);

  const provider = new ScriptedProvider([
    toolCallResult([{
      id: "s1",
      name: "read_file",
      arguments: JSON.stringify({ path: "src/a.ts", symbol: "run" })
    }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true, tools: createDefaultTools()
  });
  const result = await agent.run("inspect run", "selector-symbol");
  assert.equal(result.status, "completed");
  const toolMessage = provider.requests[1]!.messages.find(m => m.role === "tool" && m.tool_call_id === "s1");
  assert.match(toolMessage!.content ?? "", /export function run/);
  assert.ok(!(toolMessage!.content ?? "").includes("filler 99"));

  const { events } = await readTrace(new SessionStore(ws).sessionPath("selector-symbol", "trace.jsonl"));
  const query = events.find(e => e.type === "symbolQuery");
  assert.ok(query, "expected symbolQuery trace event");
  assert.equal(query!.payload.symbol, "run");
  assert.equal(query!.payload.scope, "symbol");
});

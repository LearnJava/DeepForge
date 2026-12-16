import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { LoopDetector } from "../src/progress/loop-detection.js";
import { createFsTools } from "../src/tools/fs-tools.js";
import { readTrace } from "../src/observability/trace.js";
import { SessionStore } from "../src/storage/session-store.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

test("detects identical call", () => {
  const detector = new LoopDetector({}, 2);
  const observation = {
    name: "read_file",
    args: '{"path":"src/a.ts"}',
    fileHash: "h1",
    output: "same content"
  };
  assert.equal(detector.observe(observation), undefined);
  const result = detector.observe(observation);
  assert.equal(result?.type, "identical");
  assert.ok(result?.confidence >= 0.9);
  assert.ok(result?.evidence.length);
  assert.ok(result?.suggestedStrategy);
});

test("detects semantically similar call", () => {
  const detector = new LoopDetector();
  assert.equal(detector.observe({
    name: "search_text",
    args: '{"query":"parse config file"}',
    output: "src/a.ts:1: parse config file"
  }), undefined);
  const result = detector.observe({
    name: "search_text",
    args: '{"query":"parse config files"}',
    output: "src/b.ts:2: parse config files"
  });
  assert.equal(result?.type, "semantic");
  assert.ok(result?.confidence >= 0.8);
});

test("detects repeated exploration of unchanged file", () => {
  const detector = new LoopDetector();
  const ranges = [[1, 10], [21, 10], [41, 10], [61, 10]] as const;
  let result;
  for (const [offset, limit] of ranges) {
    result = detector.observe({
      name: "read_file",
      args: JSON.stringify({ path: "src/a.ts", offset, limit }),
      fileHash: "unchanged",
      output: `lines ${offset}`
    });
  }
  assert.equal(result?.type, "revisit");
  assert.ok(result?.evidence.some(line => line.includes("src/a.ts")));
});

test("detects A-B-A-B alternation", () => {
  const detector = new LoopDetector();
  const call = (file: string) => detector.observe({
    name: "read_file",
    args: JSON.stringify({ path: file, offset: 1, limit: 10 }),
    fileHash: `hash-${file}`,
    output: `content of ${file}`
  });
  assert.equal(call("a.ts"), undefined);
  assert.equal(call("b.ts"), undefined);
  assert.equal(call("a.ts"), undefined);
  const result = call("b.ts");
  assert.equal(result?.type, "alternation");
});

test("detects search loop across different queries", () => {
  const detector = new LoopDetector();
  assert.equal(detector.observe({
    name: "search_text",
    args: '{"query":"alpha"}',
    output: "no matches for alpha"
  }), undefined);
  const result = detector.observe({
    name: "search_text",
    args: '{"query":"beta"}',
    output: "no matches for beta"
  });
  assert.equal(result?.type, "search_loop");
});

test("legitimate re-read after change not flagged", () => {
  const detector = new LoopDetector();
  const read = (fileHash: string, offset: number) => detector.observe({
    name: "read_file",
    args: JSON.stringify({ path: "src/a.ts", offset, limit: 10 }),
    fileHash,
    output: `${fileHash}-${offset}`
  });
  assert.equal(read("h1", 1), undefined);
  // After the content hash changes, the revisit counter resets to 1.
  assert.equal(read("h2", 21), undefined);
  assert.equal(read("h2", 41), undefined);
  assert.equal(read("h2", 61), undefined);
});

test("parameter drift on genuinely different ranges not false-positive", () => {
  const detector = new LoopDetector();
  assert.equal(detector.observe({
    name: "read_file",
    args: JSON.stringify({ path: "src/a.ts", offset: 1, limit: 50 }),
    fileHash: "same",
    output: "first range"
  }), undefined);
  const result = detector.observe({
    name: "read_file",
    args: JSON.stringify({ path: "src/a.ts", offset: 500, limit: 50 }),
    fileHash: "same",
    output: "far range"
  });
  assert.equal(result, undefined);
});

test("Agent.run emits loop.detected with type and suggestedStrategy", async () => {
  const ws = await tempWorkspace();
  await fs.writeFile(path.join(ws, "a.txt"), Array.from({ length: 40 }, (_, i) => `line ${i + 1}`).join("\n"));
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 1, limit: 10 }) }]),
    toolCallResult([{ id: "c2", name: "read_file", arguments: JSON.stringify({ path: "a.txt", offset: 5, limit: 10 }) }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createFsTools(),
    traceEnabled: true
  });
  const result = await agent.run("task", "loop-semantic");
  assert.equal(result.status, "completed");
  const { events } = await readTrace(new SessionStore(ws).sessionPath("loop-semantic", "trace.jsonl"));
  const detected = events.filter(e => e.type === "loop.detected");
  assert.ok(detected.some(e => e.payload.type === "semantic"));
  const semantic = detected.find(e => e.payload.type === "semantic")!;
  assert.equal(typeof semantic.payload.confidence, "number");
  assert.ok(Array.isArray(semantic.payload.evidence));
  assert.equal(typeof semantic.payload.suggestedStrategy, "string");
});

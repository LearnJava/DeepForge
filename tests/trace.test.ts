import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider, fakeTool } from "./helpers.js";
import { SessionStore } from "../src/storage/session-store.js";
import { loadConfig } from "../src/config.js";
import {
  formatTraceView,
  reconstructContextDecisions,
  readTrace
} from "../src/observability/trace.js";
import type { TraceEvent } from "../src/observability/events.js";

function traceFile(ws: string, sessionId: string): string {
  return new SessionStore(ws).sessionPath(sessionId, "trace.jsonl");
}

test("writes event per tool call", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "echo", arguments: "{}" },
      { id: "c2", name: "echo", arguments: "{\"x\":1}" }
    ]),
    toolCallResult([{ id: "c3", name: "echo", arguments: "{}" }]),
    textResult("done")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: true });
  const result = await agent.run("task", "trace-tool-calls");
  assert.equal(result.status, "completed");

  const { events, corruptLines } = await readTrace(traceFile(ws, "trace-tool-calls"));
  assert.equal(corruptLines, 0);
  const toolEvents = events.filter(e => e.type === "tool.called");
  assert.equal(toolEvents.length, 3);
  assert.deepEqual(toolEvents.map(e => e.payload.callId), ["c1", "c2", "c3"]);
  assert.ok(toolEvents.every(e => e.sessionId === "trace-tool-calls" && e.payload.name === "echo"));
});

test("writes valid JSONL", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("ok")
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: true });
  await agent.run("task", "trace-jsonl");

  const raw = await fs.readFile(traceFile(ws, "trace-jsonl"), "utf8");
  const lines = raw.split(/\r?\n/).filter(Boolean);
  assert.ok(lines.length >= 1);
  for (const line of lines) {
    const event = JSON.parse(line) as TraceEvent;
    assert.equal(typeof event.ts, "number");
    assert.equal(typeof event.sessionId, "string");
    assert.equal(typeof event.type, "string");
    assert.equal(typeof event.payload, "object");
    assert.ok(event.payload !== null);
  }
});

test("does not modify transcript", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("ok")
  ]);
  // Without trace: baseline transcript bytes.
  const baseline = makeAgent({ provider, workspace: ws, traceEnabled: false });
  await baseline.agent.run("task", "baseline");

  // With trace: compare event types/lines, excluding timestamps.
  const traced = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    textResult("ok")
  ]);
  const withTrace = makeAgent({ provider: traced, workspace: ws, traceEnabled: true });
  await withTrace.agent.run("task", "traced");

  const baseRaw = await fs.readFile(new SessionStore(ws).sessionPath("baseline", "jsonl"), "utf8");
  const tracedRaw = await fs.readFile(new SessionStore(ws).sessionPath("traced", "jsonl"), "utf8");
  const strip = (raw: string) => raw.split(/\r?\n/).filter(Boolean).map(line => {
    const ev = JSON.parse(line) as { type: string; data: unknown };
    return ev.type;
  });
  assert.deepEqual(strip(tracedRaw), strip(baseRaw));
  assert.ok(!tracedRaw.includes("tool.called"));
  assert.ok(!tracedRaw.includes("context.compacted"));
  // Trace lives in its own file and carries the event types.
  const trace = await readTrace(traceFile(ws, "traced"));
  assert.ok(trace.events.some(e => e.type === "tool.called"));
});

test("trace-view reconstructs context decisions", async () => {
  const ws = await tempWorkspace();
  // History large enough to force enforceHistoryLimit compaction on the second turn.
  const big = "x".repeat(600);
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }]),
    toolCallResult([{ id: "c2", name: "echo", arguments: "{}" }]),
    textResult("done")
  ]);
  const bigEcho = fakeTool("echo", big);
  const { agent } = makeAgent({
    provider, workspace: ws, tools: [bigEcho], traceEnabled: true,
    maxHistoryChars: 1600
  });
  const result = await agent.run("task", "trace-context");
  assert.equal(result.status, "completed");

  const { events } = await readTrace(traceFile(ws, "trace-context"));
  const decisions = reconstructContextDecisions(events);
  const compacted = decisions.find(d => d.type === "context.compacted");
  assert.ok(compacted, "expected context.compacted event");
  assert.ok(compacted.dropped.length > 0, "expected dropped messages recorded");
  const report = formatTraceView(events);
  assert.match(report, /context\.compacted/);
  assert.match(report, /dropped:/);
  assert.match(report, /messagesBefore=/);

  // A context.built event (Stage 3.6 shape) also reconstructs layer sizes + dropped.
  const built: TraceEvent = {
    ts: 1000, sessionId: "s", type: "context.built",
    payload: { layers: { L0: 120, L1: 80, L5: 40 }, dropped: ["L5: old tool output", "L4: stale result"] }
  };
  const [d] = reconstructContextDecisions([built]);
  assert.ok(d);
  assert.deepEqual(d.layers, { L0: 120, L1: 80, L5: 40 });
  assert.deepEqual(d.dropped, ["L5: old tool output", "L4: stale result"]);
});

test("trace is written to a separate flat session file and can be disabled", async () => {
  const ws = await tempWorkspace();
  const sessionId = "trace-file-layout";
  const provider = new ScriptedProvider([textResult("ok")]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: false });
  await agent.run("task", sessionId);
  const file = traceFile(ws, sessionId);
  assert.equal(path.basename(file), `${sessionId}.trace.jsonl`);
  await assert.rejects(fs.readFile(file), { code: "ENOENT" });
});

test("config trace flag defaults to true and honors DEEPFORGE_TRACE_ENABLED", () => {
  const prev = process.env.DEEPFORGE_TRACE_ENABLED;
  const ws = path.resolve(".");
  try {
    delete process.env.DEEPFORGE_TRACE_ENABLED;
    assert.equal(loadConfig(ws).trace.enabled, true);
    process.env.DEEPFORGE_TRACE_ENABLED = "false";
    assert.equal(loadConfig(ws).trace.enabled, false);
    process.env.DEEPFORGE_TRACE_ENABLED = "true";
    assert.equal(loadConfig(ws).trace.enabled, true);
  } finally {
    if (prev === undefined) delete process.env.DEEPFORGE_TRACE_ENABLED;
    else process.env.DEEPFORGE_TRACE_ENABLED = prev;
  }
});

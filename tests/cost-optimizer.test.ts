import { test } from "node:test";
import assert from "node:assert/strict";
import { analyzeTrace, findRedundantCalls, optimizeContextPack } from "../src/memory/cost-optimizer.js";
import type { ContextPack } from "../src/context/types.js";
import type { TraceEvent } from "../src/observability/events.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult } from "./helpers.js";

function event(type: TraceEvent["type"], payload: Record<string, unknown>): TraceEvent {
  return { ts: 1, sessionId: "s", type, payload };
}

const pack: ContextPack = {
  L0_goal: "# Goal\nfix parser recall-anchor-goal",
  L1_plan: "## Plan\n- [in_progress] fix recall-anchor-plan",
  L2_repoMap: "# Repository Map: demo\n- src/index.ts",
  L3_files: "- src/parser.ts (primary): recall-anchor-file",
  L4_recent: "[tool] recent output recall-anchor-recent",
  L5_history: "## Compaction summary\n- decision recall-anchor-decision",
  totalEstimatedTokens: 0,
  dropped: []
};

test("removes unused layers without recall loss", () => {
  const events: TraceEvent[] = [
    event("context.built", {
      layers: { L0: 10, L1: 10, L2: 40, L3: 20, L4: 30, L5: 50 },
      totalEstimatedTokens: 160,
      dropped: []
    }),
    event("taskstate.updated", { operation: "update_plan" }),
    event("context.compacted", { applied: true, layers: { L5: 50 } })
  ];

  const analysis = analyzeTrace(events);
  assert.equal(analysis.observed, true);
  assert.ok(analysis.layers.L0.used);
  assert.ok(analysis.layers.L1.used);
  assert.ok(analysis.layers.L5.used);
  assert.equal(analysis.layers.L2.used, false);
  assert.equal(analysis.layers.L4.used, false);
  assert.deepEqual(analysis.unusedLayers, ["L2", "L3", "L4"]);
  // L3 is anchor-bearing: reported unused but never removed from context.

  const optimized = optimizeContextPack(pack, events);
  assert.deepEqual(optimized.removedLayers, ["L2", "L4"]);
  assert.ok(optimized.savedTokens > 0);
  assert.equal(optimized.pack.L2_repoMap, "");
  assert.equal(optimized.pack.L4_recent, "");
  // Recall anchors and mandatory layers survive intact.
  assert.equal(optimized.pack.L0_goal, pack.L0_goal);
  assert.equal(optimized.pack.L1_plan, pack.L1_plan);
  assert.equal(optimized.pack.L3_files, pack.L3_files);
  assert.equal(optimized.pack.L5_history, pack.L5_history);
  assert.ok(optimized.pack.dropped.some(d => d.startsWith("L2")));
  assert.ok(optimized.pack.dropped.some(d => d.startsWith("L4")));
  assert.ok(optimized.pack.totalEstimatedTokens < 160);
});

test("keeps layers that the trace used", () => {
  const events: TraceEvent[] = [
    event("context.built", {
      layers: { L0: 10, L1: 10, L2: 40, L3: 20, L4: 30 },
      totalEstimatedTokens: 110,
      dropped: []
    }),
    event("tool.called", { name: "read_file", callKey: "read_file:{\"path\":\"src/parser.ts\"}", resultChars: 100 })
  ];
  const optimized = optimizeContextPack(pack, events);
  assert.deepEqual(optimized.removedLayers, []);
  assert.equal(optimized.pack.L2_repoMap, pack.L2_repoMap);
  assert.equal(optimized.pack.L4_recent, pack.L4_recent);
});

test("no trace observation leaves context unchanged", () => {
  const optimized = optimizeContextPack(pack, []);
  assert.deepEqual(optimized.removedLayers, []);
  assert.equal(optimized.pack.L2_repoMap, pack.L2_repoMap);
  assert.equal(optimized.pack.L4_recent, pack.L4_recent);
});

test("finds redundant read-only calls", () => {
  const events: TraceEvent[] = [
    event("tool.called", { name: "read_file", callKey: "read_file:{\"path\":\"a.ts\"}", resultChars: 100 }),
    event("tool.called", { name: "read_file", callKey: "read_file:{\"path\":\"a.ts\"}", resultChars: 100 }),
    event("tool.called", { name: "read_file", callKey: "read_file:{\"path\":\"a.ts\"}", resultChars: 100 }),
    event("tool.called", { name: "write_file", callKey: "write_file:{\"path\":\"a.ts\"}", resultChars: 10 }),
    event("tool.called", { name: "write_file", callKey: "write_file:{\"path\":\"a.ts\"}", resultChars: 10 })
  ];
  const redundant = findRedundantCalls(events);
  assert.equal(redundant.length, 1);
  assert.equal(redundant[0]!.name, "read_file");
  assert.equal(redundant[0]!.count, 3);
  assert.equal(redundant[0]!.redundantCount, 2);
  assert.ok(redundant[0]!.resultChars > 0);
});

test("agent resume omits trace-unused repo map without recall loss", async () => {
  const ws = await tempWorkspace();
  const sessionId = "cost-resume";
  const first = makeAgent({ provider: new ScriptedProvider([textResult("done")]), workspace: ws, traceEnabled: true });
  const firstResult = await first.agent.run("say done", sessionId);
  assert.equal(firstResult.status, "completed");

  const secondProvider = new ScriptedProvider([textResult("done again")]);
  const second = makeAgent({ provider: secondProvider, workspace: ws, traceEnabled: true });
  const secondResult = await second.agent.run(undefined, sessionId, true);
  assert.equal(secondResult.status, "completed");

  const analysis = second.agent.getCostAnalysis();
  assert.ok(analysis?.observed);
  assert.ok(analysis!.unusedLayers.includes("L2"));
  const prefix = second.agent.getPromptPrefix();
  assert.ok(prefix);
  assert.ok(!prefix!.layers.includes("L2"), `layers=${prefix!.layers.join(",")}`);
  assert.ok(!prefix!.text.includes("# Repository Map"));
  const requestText = secondProvider.requests[0]!.messages.map(m => m.content ?? "").join("\n");
  assert.ok(!requestText.includes("# Repository Map"));
  assert.ok(requestText.includes("[context compaction]"));
});

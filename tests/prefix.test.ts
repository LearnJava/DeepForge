import { test } from "node:test";
import assert from "node:assert/strict";
import { buildPromptPrefix, ProviderCacheAnalytics } from "../src/memory/prefix.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { makeAgent, ScriptedProvider, tempWorkspace, textResult, toolCallResult } from "./helpers.js";

const pack = {
  L0_goal: "# Goal\nFix the parser bug",
  L1_plan: "## Plan\n- [in_progress] inspect parser",
  L2_repoMap: "## Repository Map: demo\n- src/index.ts"
};

test("stable prefix ordering", () => {
  const prefix = buildPromptPrefix(pack);
  assert.deepEqual(prefix.layers, ["L0", "L1", "L2"]);
  const l0 = prefix.text.indexOf(pack.L0_goal);
  const l1 = prefix.text.indexOf(pack.L1_plan);
  const l2 = prefix.text.indexOf(pack.L2_repoMap);
  assert.ok(l0 >= 0 && l1 > l0 && l2 > l1, "layers must be ordered L0 -> L1 -> L2");

  const again = buildPromptPrefix({ ...pack });
  assert.equal(again.text, prefix.text);
  assert.equal(again.hash, prefix.hash);

  // L2 is optional: L0+L1 still form the stable prefix.
  const withoutL2 = buildPromptPrefix({ L0_goal: pack.L0_goal, L1_plan: pack.L1_plan, L2_repoMap: "" });
  assert.deepEqual(withoutL2.layers, ["L0", "L1"]);
  assert.ok(!withoutL2.text.includes("## L2"));
});

test("no timestamps in prefix", () => {
  const originalNow = Date.now;
  let prefixA;
  let prefixB;
  try {
    Date.now = () => 1_700_000_000_000;
    prefixA = buildPromptPrefix(pack);
    Date.now = () => 1_900_000_000_000;
    prefixB = buildPromptPrefix(pack);
  } finally {
    Date.now = originalNow;
  }
  assert.equal(prefixA.text, prefixB.text);
  assert.equal(prefixA.hash, prefixB.hash);
  assert.doesNotMatch(prefixA.text, /\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/);
  assert.doesNotMatch(prefixA.text, /\b1[6-9]\d{11}\b/);
});

test("analytics only from provider usage", () => {
  const prefixA = buildPromptPrefix(pack);
  const prefixB = buildPromptPrefix(pack);
  assert.equal(prefixA.hash, prefixB.hash);

  const analytics = new ProviderCacheAnalytics();
  // A stable local prefix hash never counts as a provider cache hit (ADR-004).
  assert.equal(analytics.snapshot().cachedPromptTokens, 0);
  assert.equal(analytics.snapshot().cacheHitRate, null);

  analytics.record(undefined);
  assert.equal(analytics.snapshot().requests, 1);
  assert.equal(analytics.snapshot().requestsWithUsage, 0);
  assert.equal(analytics.snapshot().cacheHitRate, null);

  analytics.record({ promptTokens: 100 });
  assert.equal(analytics.snapshot().cachedPromptTokens, 0);
  assert.equal(analytics.snapshot().cacheHitRate, null);

  analytics.record({ promptTokens: 100, cachedPromptTokens: 60 });
  assert.equal(analytics.snapshot().cachedPromptTokens, 60);
  assert.equal(analytics.snapshot().promptTokens, 200);
  assert.equal(analytics.snapshot().cacheHitRate, 0.3);
  assert.equal(analytics.snapshot().requestsWithCachedUsage, 1);
});

test("agent run emits prefix.built and provider cache analytics", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([{ id: "c1", name: "echo", arguments: "{}" }], {
      promptTokens: 100,
      cachedPromptTokens: 40,
      completionTokens: 10
    }),
    textResult("done", { usage: { promptTokens: 200, cachedPromptTokens: 150, completionTokens: 5 } })
  ]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: true });
  const result = await agent.run("summarize repo", "prefix-analytics");
  assert.equal(result.status, "completed");

  const stats = agent.getProviderCacheStats();
  assert.equal(stats.requests, 2);
  assert.equal(stats.requestsWithUsage, 2);
  assert.equal(stats.promptTokens, 300);
  assert.equal(stats.cachedPromptTokens, 190);
  assert.equal(stats.cacheHitRate, 190 / 300);
  assert.ok(agent.getPromptPrefix());

  const { events } = await readTrace(new SessionStore(ws).sessionPath("prefix-analytics", "trace.jsonl"));
  const built = events.filter(e => e.type === "prefix.built");
  assert.equal(built.length, 1);
  assert.deepEqual(built[0]!.payload.layers, ["L0", "L2"]);
  const analyticsEvents = events.filter(e => e.type === "cache.analytics");
  assert.equal(analyticsEvents.length, 2);
  assert.equal(analyticsEvents[1]!.payload.cachedPromptTokens, 190);
  assert.equal(analyticsEvents[1]!.payload.providerReported, true);
  assert.equal(analyticsEvents[1]!.payload.prefixHash, built[0]!.payload.hash);
});

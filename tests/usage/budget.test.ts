import { test } from "node:test";
import assert from "node:assert/strict";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "../helpers.js";
import { estimateCost } from "../../src/usage/cost-ledger.js";
import { summarizeUsage } from "../../src/usage/report.js";
import type { Usage } from "../../src/types.js";

const USAGE_HEAVY: Usage = { promptTokens: 1000, completionTokens: 500, cachedPromptTokens: 200 };

test("estimateCost computes uncached/cached/output split", () => {
  const price = { id: "p", currency: "USD" as const, inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 2 };
  // 800 uncached * 1 + 200 cached * 0.1 + 500 out * 2 = 800 + 20 + 1000 = 1820 /1e6
  const cost = estimateCost(USAGE_HEAVY, price);
  assert.ok(cost !== undefined);
  assert.ok(Math.abs(cost - 0.00182) < 1e-9);
});

test("estimateCost returns undefined without price or tokens", () => {
  assert.equal(estimateCost(USAGE_HEAVY, undefined), undefined);
  assert.equal(estimateCost({}, { id: "p", currency: "USD", inputPerMillion: 1, cachedInputPerMillion: 1, outputPerMillion: 1 }), undefined);
});

test("maxCostUsd budget stops the agent", async () => {
  const ws = await tempWorkspace();
  const loop = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }], USAGE_HEAVY);
  const provider = new ScriptedProvider([loop, textResult("should not reach")]);
  const { agent } = makeAgent({
    provider, workspace: ws,
    budget: { maxCostUsd: 0.0001 },
    costEstimator: () => 0.001 // each request "costs" $0.001 > budget
  });
  const result = await agent.run("task", "budget1");
  assert.equal(result.status, "budget_exceeded");
  assert.equal(provider.requests.length, 1); // second request never sent
});

test("maxTotalTokens budget stops the agent", async () => {
  const ws = await tempWorkspace();
  const loop = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }], USAGE_HEAVY);
  const provider = new ScriptedProvider([loop, textResult("nope")]);
  const { agent } = makeAgent({ provider, workspace: ws, budget: { maxTotalTokens: 100 } });
  const result = await agent.run("task", "budget2");
  assert.equal(result.status, "budget_exceeded");
});

test("maxRequests budget stops the agent", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([toolCallResult([{ id: "c", name: "echo", arguments: "{}" }])]);
  const { agent } = makeAgent({ provider, workspace: ws, budget: { maxRequests: 1 } });
  const r = await agent.run("task", "budget3");
  assert.equal(r.status, "budget_exceeded");
});

test("summarizeUsage aggregates tokens and cost", () => {
  const summary = summarizeUsage("s", [
    { at: "t", model: "m", latencyMs: 10, usage: USAGE_HEAVY },
    { at: "t", model: "m", latencyMs: 20, usage: { promptTokens: 100, completionTokens: 50 } }
  ], [{ id: "m", currency: "USD", inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 2, models: ["m"] }]);
  assert.equal(summary.requests, 2);
  assert.equal(summary.promptTokens, 1100);
  assert.equal(summary.completionTokens, 550);
  assert.equal(summary.costConfidence, "estimated");
  assert.ok(summary.estimatedCostUsd! > 0);
});

test("missing price schedule yields cost unavailable", () => {
  const summary = summarizeUsage("s", [
    { at: "t", model: "m", latencyMs: 1, usage: USAGE_HEAVY }
  ], []);
  assert.equal(summary.costConfidence, "unavailable");
  assert.equal(summary.estimatedCostUsd, undefined);
});

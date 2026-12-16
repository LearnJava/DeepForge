import { test as it } from "node:test";
import assert from "node:assert/strict";
import { spawn } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { makeAgent, tempWorkspace, textResult, toolCallResult, ScriptedProvider } from "./helpers.js";
import { loadConfig } from "../src/config.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { estimateCost } from "../src/usage/cost-ledger.js";
import type { Usage } from "../src/types.js";

const REPO_ROOT = path.resolve(import.meta.dirname, "..");
const CLI = path.join(REPO_ROOT, "src", "cli.ts");
const USAGE_HEAVY: Usage = { promptTokens: 1000, completionTokens: 500, cachedPromptTokens: 200 };

function traceFile(ws: string, sessionId: string): string {
  return new SessionStore(ws).sessionPath(sessionId, "trace.jsonl");
}

function withEnv<T>(overrides: Record<string, string | undefined>, fn: () => Promise<T> | T): Promise<T> {
  const prev = new Map<string, string | undefined>();
  for (const [k, v] of Object.entries(overrides)) {
    prev.set(k, process.env[k]);
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  return Promise.resolve()
    .then(fn)
    .finally(() => {
      for (const [k, v] of prev) {
        if (v === undefined) delete process.env[k];
        else process.env[k] = v;
      }
    });
}

function runDoctor(ws: string, extraEnv: Record<string, string>): Promise<{ code: number | null; stdout: string; stderr: string }> {
  const env: Record<string, string> = { ...process.env as Record<string, string> };
  for (const key of [
    "DEEPFORGE_BUDGET_USD", "DEEPFORGE_BUDGET_TOKENS", "DEEPFORGE_BUDGET_REQUESTS",
    "DEEPFORGE_PRICE_SCHEDULE", "DEEPFORGE_REQUIRE_PRICE_FOR_USD", "DEEPFORGE_WORKSPACE",
    "DEEPFORGE_TRACE_ENABLED", "DEEPFORGE_TASK", "DEEPFORGE_SESSION_ID", "DEEPFORGE_COMMAND"
  ]) delete env[key];
  Object.assign(env, {
    DEEPSEEK_API_KEY: "",
    DEEPSEEK_MODEL: "mock-model",
    DEEPFORGE_WORKSPACE: ws,
    ...extraEnv
  });
  return new Promise((resolve, reject) => {
    const child = spawn(process.execPath, ["--import", "tsx", CLI, "doctor"], {
      cwd: REPO_ROOT, env, stdio: ["ignore", "pipe", "pipe"], windowsHide: true
    });
    let stdout = "", stderr = "";
    child.stdout.on("data", d => { stdout += String(d); });
    child.stderr.on("data", d => { stderr += String(d); });
    const timer = setTimeout(() => { child.kill("SIGKILL"); reject(new Error("doctor timed out")); }, 30_000);
    child.once("exit", code => { clearTimeout(timer); resolve({ code, stdout, stderr }); });
    child.once("error", err => { clearTimeout(timer); reject(err); });
  });
}

it("marks cost unknown when no costEstimator", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([textResult("ok", { usage: USAGE_HEAVY })]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: true });
  const result = await agent.run("task", "cost-unknown");
  assert.equal(result.status, "completed");

  const report = agent.getBudgetReport();
  assert.equal(report.costTracking, "unknown");
  assert.equal(report.costUsd, null);

  const state = await new SessionStore(ws).loadRuntimeState("cost-unknown");
  assert.equal(state.state.totals.costUnknown, true);
  assert.equal(state.state.totals.costUsd, null);
  assert.equal(state.state.totals.requestsWithoutCostEstimate, 1);

  const { events } = await readTrace(traceFile(ws, "cost-unknown"));
  const ev = events.find(e => e.type === "budget.cost_unknown");
  assert.ok(ev, "expected budget.cost_unknown trace event");
  assert.equal(ev!.payload.reason, "no_cost_estimator");
});

it("does not treat unknown cost as zero", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([textResult("ok", { usage: USAGE_HEAVY })]);
  const { agent } = makeAgent({
    provider, workspace: ws,
    budget: { maxCostUsd: 0.0001 }
  });
  const result = await agent.run("task", "cost-not-zero");
  assert.equal(result.status, "completed");

  const report = agent.getBudgetReport();
  assert.equal(report.costUsd, null);
  assert.notEqual(report.costUsd, 0);
  assert.equal(report.costTracking, "unknown");
  assert.ok(report.warnings.some(w => /USD budget cannot be enforced/i.test(w)));
});

it("enforces token limit when cost unknown", async () => {
  const ws = await tempWorkspace();
  const loop = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }], USAGE_HEAVY);
  const provider = new ScriptedProvider([loop, textResult("unreachable")]);
  const { agent } = makeAgent({
    provider, workspace: ws, budget: { maxTotalTokens: 100 }, traceEnabled: true
  });
  const result = await agent.run("task", "token-limit-unknown");
  assert.equal(result.status, "budget_exceeded");
  assert.equal(provider.requests.length, 1);

  const { events } = await readTrace(traceFile(ws, "token-limit-unknown"));
  assert.ok(events.some(e => e.type === "budget.exceeded" && e.payload.reason === "maxTotalTokens"));
});

it("enforces request limit when cost unknown", async () => {
  const ws = await tempWorkspace();
  const loop = toolCallResult([{ id: "c", name: "echo", arguments: "{}" }], USAGE_HEAVY);
  const provider = new ScriptedProvider([loop, textResult("unreachable")]);
  const { agent } = makeAgent({
    provider, workspace: ws, budget: { maxRequests: 1 }, traceEnabled: true
  });
  const result = await agent.run("task", "request-limit-unknown");
  assert.equal(result.status, "budget_exceeded");
  assert.equal(provider.requests.length, 1);

  const { events } = await readTrace(traceFile(ws, "request-limit-unknown"));
  assert.ok(events.some(e => e.type === "budget.exceeded" && e.payload.reason === "maxRequests"));
});

it("doctor blocks USD budget without price schedule", async () => {
  const ws = await tempWorkspace();
  const res = await runDoctor(ws, { DEEPFORGE_BUDGET_USD: "0.5" });
  assert.notEqual(res.code, 0, `doctor should fail; stdout=${res.stdout} stderr=${res.stderr}`);
  assert.match(`${res.stdout}\n${res.stderr}`, /price schedule/i);
});

it("handles missing provider usage as unknown", async () => {
  const ws = await tempWorkspace();
  let estimatorCalls = 0;
  const provider = new ScriptedProvider([textResult("done")]); // no usage field
  const { agent } = makeAgent({
    provider, workspace: ws, traceEnabled: true,
    maxTurns: 3,
    costEstimator: () => { estimatorCalls++; return 0.5; }
  });
  const result = await agent.run("task", "missing-usage");
  assert.equal(result.status, "completed");
  assert.equal(estimatorCalls, 0);

  const report = agent.getBudgetReport();
  assert.equal(report.requestsUsed, 1);
  assert.equal(report.costUsd, null);
  assert.equal(report.costTracking, "unknown");
  assert.ok(report.warnings.some(w => /provider usage missing/i.test(w)));

  const state = await new SessionStore(ws).loadRuntimeState("missing-usage");
  assert.equal(state.state.totals.requests, 1);
  assert.equal(state.state.totals.requestsWithoutUsage, 1);
  assert.equal(state.state.totals.requestsWithoutCostEstimate, 1);

  const { events } = await readTrace(traceFile(ws, "missing-usage"));
  assert.ok(events.some(e => e.type === "budget.cost_unknown" && e.payload.reason === "missing_usage"));
});

it("keeps old configs working", async () => {
  const ws = await tempWorkspace();
  await fs.mkdir(path.join(ws, ".deepforge"), { recursive: true });
  await fs.writeFile(path.join(ws, ".deepforge", "config.json"), JSON.stringify({
    DEEPSEEK_MODEL: "old-model",
    DEEPFORGE_BUDGET_USD: "0.25",
    DEEPFORGE_BUDGET_TOKENS: "1000",
    DEEPFORGE_TRACE_ENABLED: "false"
  }), "utf8");

  const config = await withEnv({
    DEEPSEEK_MODEL: undefined,
    DEEPFORGE_BUDGET_USD: undefined,
    DEEPFORGE_BUDGET_TOKENS: undefined,
    DEEPFORGE_BUDGET_REQUESTS: undefined,
    DEEPFORGE_REQUIRE_PRICE_FOR_USD: undefined,
    DEEPFORGE_TRACE_ENABLED: undefined
  }, () => loadConfig(ws));

  assert.equal(config.model, "old-model");
  assert.equal(config.budget.maxCostUsd, 0.25);
  assert.equal(config.budget.maxTotalTokens, 1000);
  assert.equal(config.budget.maxRequests, undefined);
  assert.equal(config.budget.requirePriceForUsd, true);
  assert.equal(config.trace.enabled, false);
});

it("reports unknown cost in budget report", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([textResult("ok", { usage: USAGE_HEAVY })]);
  const { agent } = makeAgent({ provider, workspace: ws });
  await agent.run("task", "budget-report-unknown");

  const report = agent.getBudgetReport();
  assert.deepEqual(Object.keys(report).sort(), ["costTracking", "costUsd", "requestsUsed", "tokensUsed", "warnings"].sort());
  assert.equal(report.requestsUsed, 1);
  assert.equal(report.tokensUsed, 1500);
  assert.equal(report.costUsd, null);
  assert.equal(report.costTracking, "unknown");
  assert.ok(Array.isArray(report.warnings) && report.warnings.length > 0);
});

it("reads request budget and price opt-out from env; doctor warns on opt-out", async () => {
  const ws = await tempWorkspace();
  const config = await withEnv({
    DEEPFORGE_BUDGET_REQUESTS: "7",
    DEEPFORGE_REQUIRE_PRICE_FOR_USD: "false",
    DEEPFORGE_BUDGET_USD: undefined,
    DEEPFORGE_BUDGET_TOKENS: undefined
  }, () => loadConfig(ws));
  assert.equal(config.budget.maxRequests, 7);
  assert.equal(config.budget.requirePriceForUsd, false);

  // A known price yields a finite cost from the same estimator contract.
  assert.ok((estimateCost(USAGE_HEAVY, {
    id: "p", currency: "USD", inputPerMillion: 1, cachedInputPerMillion: 0.1, outputPerMillion: 2
  }) ?? 0) > 0);

  const res = await runDoctor(ws, {
    DEEPFORGE_BUDGET_USD: "0.5",
    DEEPFORGE_REQUIRE_PRICE_FOR_USD: "false"
  });
  assert.equal(res.code, 0, `doctor opt-out should exit 0; stdout=${res.stdout} stderr=${res.stderr}`);
  assert.match(res.stderr, /WARNING:.*price schedule/i);
});

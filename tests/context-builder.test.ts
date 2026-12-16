import { test } from "node:test";
import assert from "node:assert/strict";
import {
  buildContextPack,
  contextPackLayerSizes,
  formatAsMessages,
  type ContextInput
} from "../src/context/builder.js";
import {
  applyLayerBudgets,
  DEFAULT_LAYER_BUDGETS,
  estimateTokens,
  TRUNCATION_MARKER
} from "../src/context/budgeter.js";
import { makeAgent, tempWorkspace, textResult, ScriptedProvider } from "./helpers.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { loadConfig } from "../src/config.js";

const baseInput: ContextInput = {
  goal: "Fix the parser bug",
  criteria: [{ id: "c1", statement: "tests pass", status: "open" }],
  constraints: ["no new dependencies"],
  plan: [{ id: "p1", description: "inspect parser", status: "in_progress" }],
  nextAction: "run parser tests",
  openQuestions: ["why does it fail?"],
  lessons: ["do not guess"],
  repoMap: "## Repository Map: demo\nFiles: 2\n## Entry points\n- src/index.ts",
  files: "- src/index.ts (primary): entry",
  history: "earlier turn summary"
};

test("never drops L0/L1", () => {
  const input: ContextInput = {
    goal: "G".repeat(400),
    criteria: [{ statement: "criterion-stays-here", status: "open" }],
    plan: [{ description: "step-stays-here", status: "pending" }],
    nextAction: "next-stays-here",
    openQuestions: ["question-stays-here"],
    lessons: ["lesson-stays-here"],
    repoMap: "R".repeat(2000),
    files: "F".repeat(2000),
    history: "H".repeat(2000)
  };
  const warnings: string[] = [];
  const pack = buildContextPack(input, { maxTokens: 20, warnings });
  assert.match(pack.L0_goal, /G{400}/);
  assert.match(pack.L0_goal, /criterion-stays-here/);
  assert.match(pack.L1_plan, /step-stays-here/);
  assert.match(pack.L1_plan, /next-stays-here/);
  assert.match(pack.L1_plan, /question-stays-here/);
  assert.match(pack.L1_plan, /lesson-stays-here/);
  assert.ok(warnings.some(w => /L0\/L1/i.test(w) || /L0_goal/.test(w)));
  assert.ok(!pack.dropped.some(d => d.startsWith("L0") || d.startsWith("L1")));
});

test("respects budget", () => {
  const input: ContextInput = {
    ...baseInput,
    repoMap: "R".repeat(3000),
    files: "F".repeat(3000),
    history: "H".repeat(3000)
  };
  const pack = buildContextPack(input, { maxTokens: 200, layerBudgets: DEFAULT_LAYER_BUDGETS });
  assert.ok(pack.totalEstimatedTokens <= 200, `total=${pack.totalEstimatedTokens}`);
  const sizes = contextPackLayerSizes(pack);
  assert.equal(pack.totalEstimatedTokens, Object.values(sizes).reduce((a, b) => a + b, 0));
  for (const layer of ["L2", "L3", "L4", "L5"] as const) {
    const cap = Math.floor(200 * DEFAULT_LAYER_BUDGETS[layer]);
    assert.ok(sizes[layer] <= cap, `${layer}=${sizes[layer]} > ${cap}`);
  }
});

test("reports dropped", () => {
  const pack = buildContextPack({
    goal: "goal",
    repoMap: "R".repeat(4000),
    files: "F".repeat(4000)
  }, { maxTokens: 100 });
  assert.ok(pack.dropped.some(d => d.includes("L2_repoMap") || d.startsWith("L2")));
  assert.ok(pack.dropped.some(d => d.includes("L3_files") || d.startsWith("L3")));
  assert.ok(pack.L2_repoMap.length < 4000);
});

test("valid message array", () => {
  const pack = buildContextPack({
    ...baseInput,
    recentMessages: [
      { role: "tool", tool_call_id: "orphan", content: "orphan result" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "c1", name: "read_file", arguments: "{\"path\":\"src/index.ts\"}" }]
      },
      { role: "tool", tool_call_id: "c1", content: "file body" },
      {
        role: "assistant",
        content: null,
        tool_calls: [{ id: "c2", name: "read_file", arguments: "{\"path\":\"missing.ts\"}" }]
      }
    ]
  });
  const messages = formatAsMessages(pack, [
    { role: "tool", tool_call_id: "orphan", content: "orphan result" },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "c1", name: "read_file", arguments: "{\"path\":\"src/index.ts\"}" }]
    },
    { role: "tool", tool_call_id: "c1", content: "file body" },
    {
      role: "assistant",
      content: null,
      tool_calls: [{ id: "c2", name: "read_file", arguments: "{\"path\":\"missing.ts\"}" }]
    }
  ]);
  assert.equal(messages[0]!.role, "system");
  assert.match(messages[0]!.content ?? "", /Fix the parser bug/);
  assert.equal(messages[1]!.role, "user");
  assert.match(messages[1]!.content ?? "", /Repository Map/);
  const recent = messages.slice(2);
  assert.deepEqual(recent.map(m => m.role), ["assistant", "tool"]);
  assert.equal(recent[0]!.tool_calls?.[0]!.id, "c1");
  assert.equal(recent[1]!.tool_call_id, "c1");
  // No orphan tool message or unanswered tool call survives.
  assert.ok(!messages.some(m => m.role === "tool" && m.tool_call_id === "orphan"));
  assert.ok(!messages.some(m => m.tool_calls?.some(c => c.id === "c2")));
});

test("truncates within layer with marker", () => {
  const pack = buildContextPack({
    goal: "goal",
    criteria: [],
    history: "H".repeat(4000)
  }, { maxTokens: 100 });
  const cap = Math.floor(100 * DEFAULT_LAYER_BUDGETS.L5);
  assert.ok(pack.L5_history.endsWith(TRUNCATION_MARKER));
  assert.ok(estimateTokens(pack.L5_history) <= cap);
  assert.ok(pack.dropped.some(d => d.startsWith("L5")));
});

test("priority order correct", () => {
  const applied = applyLayerBudgets({
    L0: "a".repeat(120), // 30 tokens, over L0 budget
    L1: "b".repeat(80),  // 20 tokens
    L2: "d".repeat(60),  // 15 tokens = full L2 cap
    L3: "c".repeat(120), // 30 tokens = full L3 cap
    L4: "e".repeat(80),  // 20 tokens cap
    L5: "f".repeat(40)   // 10 tokens cap
  }, { maxTokens: 100 });
  assert.equal(applied.layers.L3.length, 120, "L3 (higher priority than L2) kept intact");
  assert.equal(applied.layers.L2.length, 60, "L2 kept intact after L3");
  assert.match(applied.layers.L4, /truncated/);
  assert.equal(applied.layers.L5, "", "L5 lowest priority is dropped first");
  assert.ok(applied.dropped.some(d => d.startsWith("L4")));
  assert.ok(applied.dropped.some(d => d.startsWith("L5")));
});

test("agent run emits context.built", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([textResult("done")]);
  const { agent } = makeAgent({ provider, workspace: ws, traceEnabled: true });
  const result = await agent.run("summarize repo", "context-trace");
  assert.equal(result.status, "completed");
  const firstReq = provider.requests[0]!;
  assert.equal(firstReq.messages[0]!.role, "system");
  assert.match(firstReq.messages[0]!.content ?? "", /summarize repo/);
  assert.ok(firstReq.messages.some(m => m.role === "user" && /Repository map/.test(m.content ?? "")));

  const { events } = await readTrace(new SessionStore(ws).sessionPath("context-trace", "trace.jsonl"));
  const built = events.find(e => e.type === "context.built");
  assert.ok(built, "expected context.built event");
  assert.ok(built!.payload.layers && typeof built!.payload.layers === "object");
  assert.ok(Array.isArray(built!.payload.dropped));
});

test("config parses context settings", async () => {
  const ws = await tempWorkspace();
  const prev = {
    enabled: process.env.DEEPFORGE_CONTEXT_ENABLED,
    max: process.env.DEEPFORGE_CONTEXT_MAX_TOKENS,
    budgets: process.env.DEEPFORGE_CONTEXT_LAYER_BUDGETS
  };
  process.env.DEEPFORGE_CONTEXT_ENABLED = "false";
  process.env.DEEPFORGE_CONTEXT_MAX_TOKENS = "1234";
  process.env.DEEPFORGE_CONTEXT_LAYER_BUDGETS = JSON.stringify({ L3: 0.5 });
  try {
    const config = loadConfig(ws);
    assert.equal(config.context.enabled, false);
    assert.equal(config.context.maxTokens, 1234);
    assert.equal(config.context.layerBudgets.L3, 0.5);
    assert.equal(config.context.layerBudgets.L0, DEFAULT_LAYER_BUDGETS.L0);
  } finally {
    if (prev.enabled === undefined) delete process.env.DEEPFORGE_CONTEXT_ENABLED;
    else process.env.DEEPFORGE_CONTEXT_ENABLED = prev.enabled;
    if (prev.max === undefined) delete process.env.DEEPFORGE_CONTEXT_MAX_TOKENS;
    else process.env.DEEPFORGE_CONTEXT_MAX_TOKENS = prev.max;
    if (prev.budgets === undefined) delete process.env.DEEPFORGE_CONTEXT_LAYER_BUDGETS;
    else process.env.DEEPFORGE_CONTEXT_LAYER_BUDGETS = prev.budgets;
  }
});

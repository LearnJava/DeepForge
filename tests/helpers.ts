import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { Agent, type ProviderLike } from "../src/runtime/agent.js";
import { SessionStore } from "../src/storage/session-store.js";
import { PermissionGate } from "../src/runtime/permissions.js";
import type { Budget, CompletionRequest, CompletionResult, Tool, Usage } from "../src/types.js";

export async function tempWorkspace(): Promise<string> {
  return fs.mkdtemp(path.join(os.tmpdir(), "deepforge-test-"));
}

export function textResult(content: string, extra: Partial<CompletionResult> = {}): CompletionResult {
  return {
    message: { role: "assistant", content },
    model: "mock",
    latencyMs: 1,
    ...extra
  };
}

export function toolCallResult(calls: Array<{ id: string; name: string; arguments: string }>, usage?: Usage): CompletionResult {
  return {
    message: { role: "assistant", content: null, tool_calls: calls },
    model: "mock",
    latencyMs: 1,
    finishReason: "tool_calls",
    ...(usage ? { usage } : {})
  };
}

/** Provider that replays a script of results; records every request. */
export class ScriptedProvider implements ProviderLike {
  requests: CompletionRequest[] = [];
  private index = 0;
  constructor(private readonly script: Array<CompletionResult | ((req: CompletionRequest) => CompletionResult)>) {}
  async complete(request: CompletionRequest): Promise<CompletionResult> {
    // Snapshot messages — the agent mutates the array after this returns.
    this.requests.push({ ...request, messages: request.messages.map(m => ({ ...m })) });
    const next = this.script[Math.min(this.index++, this.script.length - 1)];
    return typeof next === "function" ? next(request) : next!;
  }
}

export function fakeTool(name: string, output = "tool output", category: Tool["category"] = "read"): Tool {
  return {
    category,
    definition: {
      type: "function",
      function: {
        name,
        description: `fake ${name}`,
        parameters: { type: "object", properties: {}, additionalProperties: false }
      }
    },
    execute: async () => ({ ok: true, output })
  };
}

export function makeAgent(opts: {
  provider: ProviderLike;
  workspace: string;
  store?: SessionStore;
  tools?: Tool[];
  askUser?: () => Promise<"allow" | "session" | "deny">;
  budget?: Budget;
  loopRepeatLimit?: number;
  maxTurns?: number;
  maxHistoryChars?: number;
  traceEnabled?: boolean;
  forceCompaction?: () => boolean | Promise<boolean>;
  costEstimator?: (usage: Usage, model: string) => number | undefined;
  quality?: {
    enabled: boolean;
    maxVerificationRetries: number;
    forbiddenPaths?: string[];
    allowedPaths?: string[];
    allowedCommands?: string[];
  };
  policies?: Partial<Record<import("../src/types.js").PermissionCategory, import("../src/types.js").PermissionPolicy>>;
  progress?: {
    enabled: boolean;
    controllerEnabled?: boolean;
    difficulty?: "small" | "medium" | "hard";
    maxStepsWithoutProgress: number;
    maxTokensWithoutProgress: number;
    loopWindow?: number;
    similarityThreshold?: number;
    maxRevisitCount?: number;
    maxInterventions?: number;
    cooldownTurns?: number;
    progressScoreThreshold?: number;
  };
  memory?: { enabled: boolean };
  cache?: { enabled: boolean; ttlMs?: number };
}) {
  const store = opts.store ?? new SessionStore(opts.workspace);
  const agent = new Agent(opts.provider as never, store, opts.tools ?? [fakeTool("echo")], {
    model: "mock",
    maxTurns: opts.maxTurns ?? 10,
    maxOutputTokens: 1000,
    maxToolCallsPerTurn: 8,
    maxToolOutputChars: 10_000,
    maxFileBytes: 100_000,
    maxCommandSeconds: 30,
    loopRepeatLimit: opts.loopRepeatLimit ?? 3,
    maxHistoryChars: opts.maxHistoryChars ?? 400_000,
    workspace: opts.workspace,
    budget: opts.budget ?? {},
    ...(opts.traceEnabled !== undefined ? { traceEnabled: opts.traceEnabled } : {}),
    ...(opts.forceCompaction ? { forceCompaction: opts.forceCompaction } : {}),
    ...(opts.quality ? { quality: opts.quality } : {}),
    ...(opts.progress ? { progress: opts.progress } : {}),
    ...(opts.memory ? { memory: opts.memory } : {}),
    ...(opts.cache ? { cache: opts.cache } : {}),
    permissions: new PermissionGate({
      policies: {
        read: "allow", write: "allow", execute: "allow", destructive: "allow", network: "allow",
        ...(opts.policies ?? {})
      },
      toolPolicies: {}
    }),
    askUser: opts.askUser ?? (async () => "allow"),
    ...(opts.costEstimator ? { costEstimator: opts.costEstimator } : {})
  });
  return { agent, store };
}

export { test };

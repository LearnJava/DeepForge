import "dotenv/config";
import fs from "node:fs";
import path from "node:path";
import { z } from "zod";
import { DEFAULT_POLICIES, type PermissionConfig } from "./runtime/permissions.js";
import { DEFAULT_LAYER_BUDGETS } from "./context/budgeter.js";
import type { ContextLayer, LayerBudgets } from "./context/types.js";
import { DEFAULT_TEST_TIMEOUT_MS } from "./quality/test-runner.js";
import { DEFAULT_FORBIDDEN_PATHS } from "./quality/policy.js";
import type { Budget, PermissionCategory, PermissionPolicy } from "./types.js";

const policySchema = z.enum(["deny", "ask", "allow", "session"]);

const schema = z.object({
  DEEPSEEK_API_KEY: z.string().default(""),
  DEEPSEEK_BASE_URL: z.string().url().default("https://api.deepseek.com"),
  DEEPSEEK_MODEL: z.string().default(""),
  DEEPSEEK_TIMEOUT_MS: z.coerce.number().int().positive().default(120_000),
  DEEPSEEK_MAX_OUTPUT_TOKENS: z.coerce.number().int().positive().default(8192),
  DEEPFORGE_WORKSPACE: z.string().default("."),
  DEEPFORGE_MAX_TURNS: z.coerce.number().int().positive().default(20),
  DEEPFORGE_MAX_TOOL_CALLS_PER_TURN: z.coerce.number().int().positive().default(8),
  DEEPFORGE_MAX_TOOL_OUTPUT_CHARS: z.coerce.number().int().positive().default(20_000),
  DEEPFORGE_MAX_FILE_BYTES: z.coerce.number().int().positive().default(200_000),
  DEEPFORGE_MAX_COMMAND_SECONDS: z.coerce.number().int().positive().default(120),
  DEEPFORGE_LOOP_REPEAT_LIMIT: z.coerce.number().int().positive().default(3),
  DEEPFORGE_MAX_HISTORY_CHARS: z.coerce.number().int().positive().default(400_000),
  DEEPFORGE_TRACE_ENABLED: z.string().default("true"),
  DEEPFORGE_BUDGET_USD: z.coerce.number().positive().optional(),
  DEEPFORGE_BUDGET_TOKENS: z.coerce.number().int().positive().optional(),
  DEEPFORGE_BUDGET_REQUESTS: z.coerce.number().int().positive().optional(),
  DEEPFORGE_REQUIRE_PRICE_FOR_USD: z.string().default("true"),
  DEEPFORGE_SCANNER_MAX_FILES: z.coerce.number().int().positive().default(20_000),
  DEEPFORGE_SCANNER_MAX_DEPTH: z.coerce.number().int().nonnegative().default(12),
  DEEPFORGE_SCANNER_TIMEOUT_MS: z.coerce.number().int().positive().default(15_000),
  DEEPFORGE_SCANNER_LARGE_FILE_BYTES: z.coerce.number().int().positive().default(524_288),
  DEEPFORGE_CONTEXT_ENABLED: z.string().default("true"),
  DEEPFORGE_CONTEXT_MAX_TOKENS: z.coerce.number().int().positive().default(32_000),
  DEEPFORGE_CONTEXT_LAYER_BUDGETS: z.string().default(JSON.stringify(DEFAULT_LAYER_BUDGETS)),
  DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD: z.coerce.number().gt(0).lte(1).default(0.8),
  DEEPFORGE_QUALITY_TEST_TIMEOUT_MS: z.coerce.number().int().positive().default(DEFAULT_TEST_TIMEOUT_MS),
  DEEPFORGE_QUALITY_ENABLED: z.string().default("true"),
  DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES: z.coerce.number().int().nonnegative().default(3),
  DEEPFORGE_PROGRESS_ENABLED: z.string().default("true"),
  DEEPFORGE_PROGRESS_CONTROLLER_ENABLED: z.string().default("true"),
  DEEPFORGE_TASK_DIFFICULTY: z.enum(["small", "medium", "hard"]).default("medium"),
  DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS: z.coerce.number().int().positive().default(6),
  DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS: z.coerce.number().int().positive().default(20_000),
  DEEPFORGE_PROGRESS_LOOP_WINDOW: z.coerce.number().int().positive().default(6),
  DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD: z.coerce.number().gt(0).lte(1).default(0.8),
  DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT: z.coerce.number().int().positive().default(3),
  DEEPFORGE_INTELLIGENCE_ENABLED: z.string().default("true"),
  DEEPFORGE_INTELLIGENCE_LSP_ENABLED: z.string().default("false"),
  DEEPFORGE_MEMORY_ENABLED: z.string().default("true"),
  DEEPFORGE_CACHE_ENABLED: z.string().default("true"),
  DEEPFORGE_CACHE_TTL_MS: z.coerce.number().int().positive().default(3_600_000),
  DEEPFORGE_QUALITY_FORBIDDEN_PATHS: z.string().default(JSON.stringify(DEFAULT_FORBIDDEN_PATHS)),
  DEEPFORGE_QUALITY_ALLOWED_PATHS: z.string().default(""),
  DEEPFORGE_QUALITY_ALLOWED_COMMANDS: z.string().default(""),
  DEEPFORGE_PERMISSION_READ: policySchema.default("allow"),
  DEEPFORGE_PERMISSION_WRITE: policySchema.default("ask"),
  DEEPFORGE_PERMISSION_EXECUTE: policySchema.default("ask"),
  DEEPFORGE_PERMISSION_DESTRUCTIVE: policySchema.default("ask"),
  DEEPFORGE_PERMISSION_NETWORK: policySchema.default("ask"),
  DEEPFORGE_PRICE_SCHEDULE: z.string().default("")
});

export interface AppConfig {
  apiKey: string;
  baseUrl: string;
  model: string;
  timeoutMs: number;
  maxOutputTokens: number;
  workspace: string;
  maxTurns: number;
  maxToolCallsPerTurn: number;
  maxToolOutputChars: number;
  maxFileBytes: number;
  maxCommandSeconds: number;
  loopRepeatLimit: number;
  maxHistoryChars: number;
  budget: Budget;
  permissions: PermissionConfig;
  priceSchedulePath: string;
  trace: { enabled: boolean };
  scanner: {
    maxFiles: number;
    maxDepth: number;
    timeoutMs: number;
    largeFileBytes: number;
  };
  context: {
    enabled: boolean;
    maxTokens: number;
    layerBudgets: LayerBudgets;
    compactionThreshold: number;
  };
  quality: {
    testTimeoutMs: number;
    enabled: boolean;
    maxVerificationRetries: number;
    forbiddenPaths: string[];
    allowedPaths?: string[];
    allowedCommands?: string[];
  };
  progress: {
    enabled: boolean;
    controllerEnabled: boolean;
    difficulty: "small" | "medium" | "hard";
    maxStepsWithoutProgress: number;
    maxTokensWithoutProgress: number;
    loopWindow: number;
    similarityThreshold: number;
    maxRevisitCount: number;
  };
  intelligence: {
    enabled: boolean;
    lspEnabled: boolean;
  };
  memory: {
    enabled: boolean;
  };
  cache: {
    enabled: boolean;
    ttlMs: number;
  };
}

function parseLayerBudgets(raw: string): LayerBudgets {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error("DEEPFORGE_CONTEXT_LAYER_BUDGETS must be valid JSON.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) {
    throw new Error("DEEPFORGE_CONTEXT_LAYER_BUDGETS must be a JSON object.");
  }
  const budgets: LayerBudgets = { ...DEFAULT_LAYER_BUDGETS };
  for (const layer of ["L0", "L1", "L2", "L3", "L4", "L5"] as ContextLayer[]) {
    const value = (parsed as Record<string, unknown>)[layer];
    if (value === undefined) continue;
    if (typeof value !== "number" || !Number.isFinite(value) || value < 0) {
      throw new Error(`DEEPFORGE_CONTEXT_LAYER_BUDGETS.${layer} must be a non-negative number.`);
    }
    budgets[layer] = value;
  }
  return budgets;
}

function parsePolicyEnv(env: Record<string, string | undefined>): PermissionConfig {
  const policies = { ...DEFAULT_POLICIES } as Record<PermissionCategory, PermissionPolicy>;
  for (const category of Object.keys(DEFAULT_POLICIES) as PermissionCategory[]) {
    const raw = env[`DEEPFORGE_PERMISSION_${category.toUpperCase()}`];
    if (raw) policies[category] = raw as PermissionPolicy;
  }
  return { policies, toolPolicies: {} };
}

function parseBool(raw: string): boolean {
  return !/^(false|0|off|no)$/i.test(raw.trim());
}

function parseStringArrayEnv(name: string, raw: string): string[] | undefined {
  if (!raw.trim()) return undefined;
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    throw new Error(`${name} must be valid JSON.`);
  }
  if (!Array.isArray(parsed) || parsed.some(value => typeof value !== "string")) {
    throw new Error(`${name} must be a JSON array of strings.`);
  }
  return parsed;
}

/**
 * Loads `.deepforge/config.json` from the workspace. Keys use the same names
 * as environment variables (DEEPSEEK_*, DEEPFORGE_*). Secrets must NOT be
 * stored here — API keys live in .env / environment only.
 */
function loadProjectConfig(cwd: string): Record<string, string> {
  const file = path.join(cwd, ".deepforge", "config.json");
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Record<string, unknown>;
    const out: Record<string, string> = {};
    for (const [k, v] of Object.entries(parsed)) {
      if (typeof v === "string" || typeof v === "number" || typeof v === "boolean") out[k] = String(v);
    }
    return out;
  } catch {
    return {};
  }
}

export function loadConfig(cwd = process.cwd()): AppConfig {
  // Precedence: project config < environment < (future CLI flags).
  // Only env vars that are actually set override the file.
  const fileConfig = loadProjectConfig(cwd);
  const definedEnv = Object.fromEntries(
    Object.entries(process.env).filter(([, v]) => v !== undefined)
  ) as Record<string, string>;
  const env = schema.parse({ ...fileConfig, ...definedEnv });
  const forbiddenPaths = parseStringArrayEnv("DEEPFORGE_QUALITY_FORBIDDEN_PATHS", env.DEEPFORGE_QUALITY_FORBIDDEN_PATHS)
    ?? DEFAULT_FORBIDDEN_PATHS;
  const allowedPaths = parseStringArrayEnv("DEEPFORGE_QUALITY_ALLOWED_PATHS", env.DEEPFORGE_QUALITY_ALLOWED_PATHS);
  const allowedCommands = parseStringArrayEnv("DEEPFORGE_QUALITY_ALLOWED_COMMANDS", env.DEEPFORGE_QUALITY_ALLOWED_COMMANDS);
  return {
    apiKey: env.DEEPSEEK_API_KEY,
    baseUrl: env.DEEPSEEK_BASE_URL.replace(/\/+$/, ""),
    model: env.DEEPSEEK_MODEL,
    timeoutMs: env.DEEPSEEK_TIMEOUT_MS,
    maxOutputTokens: env.DEEPSEEK_MAX_OUTPUT_TOKENS,
    workspace: path.resolve(cwd, env.DEEPFORGE_WORKSPACE),
    maxTurns: env.DEEPFORGE_MAX_TURNS,
    maxToolCallsPerTurn: env.DEEPFORGE_MAX_TOOL_CALLS_PER_TURN,
    maxToolOutputChars: env.DEEPFORGE_MAX_TOOL_OUTPUT_CHARS,
    maxFileBytes: env.DEEPFORGE_MAX_FILE_BYTES,
    maxCommandSeconds: env.DEEPFORGE_MAX_COMMAND_SECONDS,
    loopRepeatLimit: env.DEEPFORGE_LOOP_REPEAT_LIMIT,
    maxHistoryChars: env.DEEPFORGE_MAX_HISTORY_CHARS,
    budget: {
      ...(env.DEEPFORGE_BUDGET_USD !== undefined ? { maxCostUsd: env.DEEPFORGE_BUDGET_USD } : {}),
      ...(env.DEEPFORGE_BUDGET_TOKENS !== undefined ? { maxTotalTokens: env.DEEPFORGE_BUDGET_TOKENS } : {}),
      ...(env.DEEPFORGE_BUDGET_REQUESTS !== undefined ? { maxRequests: env.DEEPFORGE_BUDGET_REQUESTS } : {}),
      requirePriceForUsd: parseBool(env.DEEPFORGE_REQUIRE_PRICE_FOR_USD)
    },
    permissions: parsePolicyEnv(env as unknown as Record<string, string | undefined>),
    priceSchedulePath: env.DEEPFORGE_PRICE_SCHEDULE
      ? path.resolve(cwd, env.DEEPFORGE_PRICE_SCHEDULE)
      : "",
    trace: {
      enabled: parseBool(env.DEEPFORGE_TRACE_ENABLED)
    },
    scanner: {
      maxFiles: env.DEEPFORGE_SCANNER_MAX_FILES,
      maxDepth: env.DEEPFORGE_SCANNER_MAX_DEPTH,
      timeoutMs: env.DEEPFORGE_SCANNER_TIMEOUT_MS,
      largeFileBytes: env.DEEPFORGE_SCANNER_LARGE_FILE_BYTES
    },
    context: {
      enabled: parseBool(env.DEEPFORGE_CONTEXT_ENABLED),
      maxTokens: env.DEEPFORGE_CONTEXT_MAX_TOKENS,
      layerBudgets: parseLayerBudgets(env.DEEPFORGE_CONTEXT_LAYER_BUDGETS),
      compactionThreshold: env.DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD
    },
    quality: {
      testTimeoutMs: env.DEEPFORGE_QUALITY_TEST_TIMEOUT_MS,
      enabled: parseBool(env.DEEPFORGE_QUALITY_ENABLED),
      maxVerificationRetries: env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES,
      forbiddenPaths,
      ...(allowedPaths !== undefined ? { allowedPaths } : {}),
      ...(allowedCommands !== undefined ? { allowedCommands } : {})
    },
    progress: {
      enabled: parseBool(env.DEEPFORGE_PROGRESS_ENABLED),
      controllerEnabled: parseBool(env.DEEPFORGE_PROGRESS_CONTROLLER_ENABLED),
      difficulty: env.DEEPFORGE_TASK_DIFFICULTY,
      maxStepsWithoutProgress: env.DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS,
      maxTokensWithoutProgress: env.DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS,
      loopWindow: env.DEEPFORGE_PROGRESS_LOOP_WINDOW,
      similarityThreshold: env.DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD,
      maxRevisitCount: env.DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT
    },
    intelligence: {
      enabled: parseBool(env.DEEPFORGE_INTELLIGENCE_ENABLED),
      lspEnabled: parseBool(env.DEEPFORGE_INTELLIGENCE_LSP_ENABLED)
    },
    memory: {
      enabled: parseBool(env.DEEPFORGE_MEMORY_ENABLED)
    },
    cache: {
      enabled: parseBool(env.DEEPFORGE_CACHE_ENABLED),
      ttlMs: env.DEEPFORGE_CACHE_TTL_MS
    }
  };
}

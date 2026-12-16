#!/usr/bin/env node
import crypto from "node:crypto";
import { execFile } from "node:child_process";
import fs from "node:fs";
import { promisify } from "node:util";
import path from "node:path";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { loadConfig } from "./config.js";
import { DeepSeekProvider } from "./provider/deepseek.js";
import { SessionStore } from "./storage/session-store.js";
import { createDefaultTools } from "./tools/index.js";
import { Agent } from "./runtime/agent.js";
import { PermissionGate } from "./runtime/permissions.js";
import { acquireSessionLock, SessionLockError } from "./runtime/session-lock.js";
import { EventLog } from "./runtime/event-log.js";
import { loadPriceSchedules, findSchedule } from "./usage/pricing.js";
import { estimateCost } from "./usage/cost-ledger.js";
import type { PriceFile } from "./usage/pricing.js";
import { summarizeUsage, formatSummary, type UsageRecord } from "./usage/report.js";
import type { AgentStatus, ApprovalAnswer, PermissionCategory } from "./types.js";

const execFileAsync = promisify(execFile);
const VERSION = "0.1.0-dev";

/** Process exit codes — stable contract for process supervisors (AgentForge). */
export const EXIT_CODES: Record<AgentStatus | "usage_error" | "lock_conflict", number> = {
  completed: 0,
  failed: 1,
  usage_error: 2,
  lock_conflict: 3,
  cancelled: 130, // 128 + SIGINT
  budget_exceeded: 4,
  max_turns_reached: 5,
  awaiting_approval: 6,
  not_completed: 7,
  stalled: 8
};

function help(): void {
  console.log(`DeepForge ${VERSION}

Usage:
  deepforge [chat]            interactive session with slash commands
  deepforge init
  deepforge doctor
  deepforge run <task> [--resume <session-id>] [--yes]
  deepforge resume <session-id> [task...]
  deepforge sessions
  deepforge session show <session-id>
  deepforge session export <session-id>
  deepforge usage [session-id]
  deepforge cost [--session <id>] [--today]
  deepforge --help

Environment:
  DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL
  DEEPFORGE_WORKSPACE, DEEPFORGE_MAX_TURNS
  DEEPFORGE_PERMISSION_{READ,WRITE,EXECUTE,DESTRUCTIVE,NETWORK}=deny|ask|allow|session
  DEEPFORGE_BUDGET_USD, DEEPFORGE_BUDGET_TOKENS, DEEPFORGE_BUDGET_REQUESTS
  DEEPFORGE_REQUIRE_PRICE_FOR_USD (default true)
  DEEPFORGE_TRACE_ENABLED (default true)
  Headless/process mode (see docs/PROCESS_CONTROL.md):
  DEEPFORGE_TASK, DEEPFORGE_SESSION_ID, DEEPFORGE_COMMAND=run|resume,
  DEEPFORGE_YES=1, DEEPFORGE_EVENT_LOG=<path-to-jsonl>
`);
}

async function askApproval(
  toolName: string,
  category: PermissionCategory,
  description: string,
  preview?: string
): Promise<ApprovalAnswer> {
  // Non-interactive stdin (spawned process, pipe): never block on a prompt.
  // Safe default is deny; use DEEPFORGE_YES=1 or explicit permission policies.
  if (!stdin.isTTY) {
    console.error(`[approval] ${toolName} [${category}] — non-interactive session, auto-denied`);
    return "deny";
  }
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    console.log(`\n[approval required] ${toolName} [${category}]`);
    console.log(`  ${description}`);
    if (preview) console.log(`  preview:\n${preview.split("\n").map(l => `    ${l}`).join("\n")}`);
    const answer = await rl.question("Allow? [y]es / [s]ession / [n]o: ");
    const a = answer.trim().toLowerCase();
    if (a === "y" || a === "yes") return "allow";
    if (a === "s" || a === "session") return "session";
    return "deny";
  } finally {
    rl.close();
  }
}

type Schedules = PriceFile["schedules"];

function makeCostEstimator(schedules: Schedules) {
  if (!schedules.length) return undefined;
  return (usage: Parameters<typeof estimateCost>[0], model: string) => {
    const s = findSchedule(schedules, model);
    return s ? estimateCost(usage, s) : undefined;
  };
}

function createAgent(
  config: ReturnType<typeof loadConfig>,
  store: SessionStore,
  askUser = askApproval,
  autoYes = false,
  overrides: { model?: string; gate?: PermissionGate; schedules?: Schedules; eventLog?: EventLog } = {}
) {
  const provider = new DeepSeekProvider(config.apiKey, config.baseUrl, config.timeoutMs);
  const gate = overrides.gate ?? new PermissionGate(config.permissions);
  if (autoYes) {
    for (const category of ["read", "write", "execute", "destructive", "network"] as const) {
      gate.config.policies[category] = "allow";
    }
  }
  const costEstimator = makeCostEstimator(overrides.schedules ?? []);
  return new Agent(provider, store, createDefaultTools(), {
    model: overrides.model ?? config.model,
    maxTurns: config.maxTurns,
    maxOutputTokens: config.maxOutputTokens,
    maxToolCallsPerTurn: config.maxToolCallsPerTurn,
    maxToolOutputChars: config.maxToolOutputChars,
    maxFileBytes: config.maxFileBytes,
    maxCommandSeconds: config.maxCommandSeconds,
    loopRepeatLimit: config.loopRepeatLimit,
    maxHistoryChars: config.maxHistoryChars,
    workspace: config.workspace,
    budget: config.budget,
    permissions: gate,
    traceEnabled: config.trace.enabled,
    context: config.context,
    quality: config.quality,
    progress: config.progress,
    memory: config.memory,
    cache: config.cache,
    ...(costEstimator ? { costEstimator } : {}),
    ...(overrides.eventLog ? {
      onEvent: (event: { type: string; data?: Record<string, unknown> }) => {
        const type = event.type === "tool_call" || event.type === "tool_result" ? "tool_activity"
          : event.type === "llm_request" ? "llm_request" : event.type === "llm_response" ? "llm_response"
          : event.type;
        overrides.eventLog!.emit(type, event.data ?? {});
      }
    } : {}),
    askUser: autoYes ? async () => "allow" : askUser
  });
}

async function runAgent(config: ReturnType<typeof loadConfig>, store: SessionStore, task: string | undefined, sessionId: string, resume: boolean, autoYes: boolean): Promise<AgentStatus> {
  if (!config.model) throw new Error("DEEPSEEK_MODEL is missing.");
  if (!config.apiKey) throw new Error("DEEPSEEK_API_KEY is missing. Set it in .env.");
  const lock = acquireSessionLock(config.workspace, sessionId);
  const eventLog = process.env.DEEPFORGE_EVENT_LOG
    ? new EventLog(process.env.DEEPFORGE_EVENT_LOG, sessionId)
    : undefined;
  const controller = new AbortController();
  const onSigint = () => {
    console.log("\nInterrupt received — finishing current step and saving state...");
    controller.abort();
  };
  const onSigterm = () => {
    console.log("\nSIGTERM received — aborting and saving state...");
    controller.abort();
  };
  process.on("SIGINT", onSigint);
  process.on("SIGTERM", onSigterm);
  try {
    eventLog?.emit("session_started", { pid: process.pid, model: config.model, workspace: config.workspace });
    eventLog?.emit("task_started", { task: task ?? "(resume)", resume });
    const schedules = await loadPriceSchedules(config.priceSchedulePath);
    if (config.budget.maxCostUsd !== undefined && !findSchedule(schedules, config.model)) {
      if (config.budget.requirePriceForUsd === false) {
        console.warn(`[budget] WARNING: USD budget $${config.budget.maxCostUsd} has no price schedule for model "${config.model}"; cost is unknown, token/request/turn limits remain active.`);
      }
    }
    const agent = createAgent(config, store, async (name, category, description, preview) => {
      eventLog?.emit("approval_required", { tool: name, category });
      return askApproval(name, category, description, preview);
    }, autoYes, { schedules, ...(eventLog ? { eventLog } : {}) });
    const result = await agent.run(task, sessionId, resume, controller.signal);
    console.log(`\n[${result.status}] turns=${result.turnsUsed} toolCalls=${result.toolCallsUsed}`);
    console.log(result.answer);
    console.log(`\nSession: ${sessionId}`);
    eventLog?.emit(`task_${result.status}`, { turns: result.turnsUsed, toolCalls: result.toolCallsUsed });
    eventLog?.emit("session_finished", { status: result.status });
    return result.status;
  } finally {
    process.off("SIGINT", onSigint);
    process.off("SIGTERM", onSigterm);
    lock.release();
  }
}

function newSessionId(): string {
  return `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}`;
}

async function cmdInit(config: ReturnType<typeof loadConfig>): Promise<void> {
  const envPath = path.join(process.cwd(), ".env");
  const envExample = path.join(process.cwd(), ".env.example");
  if (fs.existsSync(envPath)) {
    console.log(".env already exists — leaving it untouched.");
  } else if (fs.existsSync(envExample)) {
    fs.copyFileSync(envExample, envPath);
    console.log("Created .env from .env.example. Edit it and set DEEPSEEK_API_KEY and DEEPSEEK_MODEL.");
  } else {
    fs.writeFileSync(envPath, "DEEPSEEK_API_KEY=\nDEEPSEEK_BASE_URL=https://api.deepseek.com\nDEEPSEEK_MODEL=deepseek-flash\n");
    console.log("Created .env. Edit it and set DEEPSEEK_API_KEY.");
  }
  const deepforgeDir = path.join(config.workspace, ".deepforge");
  fs.mkdirSync(deepforgeDir, { recursive: true });
  console.log(`Workspace: ${config.workspace}`);
  console.log("Next: fill DEEPSEEK_API_KEY in .env, then run `deepforge doctor`.");
}

async function cmdDoctor(config: ReturnType<typeof loadConfig>): Promise<void> {
  console.log(`Node: ${process.version}`);
  console.log(`Platform: ${process.platform}`);
  console.log(`Workspace: ${config.workspace} ${fs.existsSync(config.workspace) ? "(exists)" : "(MISSING)"}`);
  console.log(`API key: ${config.apiKey ? "configured" : "MISSING"}`);
  console.log(`Base URL: ${config.baseUrl}`);
  console.log(`Model: ${config.model || "MISSING"}`);
  console.log(`Max turns: ${config.maxTurns} | max tool calls/turn: ${config.maxToolCallsPerTurn}`);
  console.log(`Permissions: read=${config.permissions.policies.read} write=${config.permissions.policies.write} execute=${config.permissions.policies.execute} destructive=${config.permissions.policies.destructive} network=${config.permissions.policies.network}`);
  try {
    await execFileAsync("git", ["--version"], { timeout: 5000 });
    console.log("Git: available");
  } catch {
    console.log("Git: NOT available (git tools will fail)");
  }
  const store = new SessionStore(config.workspace);
  console.log(`Sessions dir: ${path.dirname((store as unknown as { dir: string }).dir)} -> writable check...`);
  try {
    await fs.promises.mkdir(path.join(config.workspace, ".deepforge", "sessions"), { recursive: true });
    console.log("Session storage: writable");
  } catch {
    console.log("Session storage: NOT writable");
  }
  console.log(`Budget: ${JSON.stringify(config.budget)}`);
  if (config.budget.maxCostUsd !== undefined) {
    const schedules = await loadPriceSchedules(config.priceSchedulePath);
    const price = findSchedule(schedules, config.model);
    console.log(`Price schedule: ${price ? `${price.id} (model ${config.model || "?"})` : "none for the configured model"}`);
    if (!price) {
      const detail = `USD budget $${config.budget.maxCostUsd} cannot be enforced without a price schedule for model "${config.model || "(unset)"}".`;
      if (config.budget.requirePriceForUsd === false) {
        console.warn(`WARNING: ${detail} Token/request/turn limits remain active.`);
      } else {
        throw new Error(`${detail} Set DEEPFORGE_PRICE_SCHEDULE or DEEPFORGE_REQUIRE_PRICE_FOR_USD=false to opt out.`);
      }
    }
  }
  if (config.apiKey && config.model) {
    process.stdout.write("DeepSeek API: checking...");
    try {
      const provider = new DeepSeekProvider(config.apiKey, config.baseUrl, 15_000);
      await provider.complete({
        model: config.model,
        messages: [{ role: "user", content: "Reply with the single word: ok" }],
        maxTokens: 16
      });
      console.log(" reachable");
    } catch (error) {
      console.log(` FAILED — ${error instanceof Error ? error.message.slice(0, 200) : error}`);
    }
  } else {
    console.log("DeepSeek API: skipped (key or model missing)");
  }
}

async function cmdSessions(store: SessionStore): Promise<void> {
  const ids = await store.list();
  if (!ids.length) { console.log("No sessions."); return; }
  for (const id of ids.slice(0, 30)) {
    const meta = await store.summarize(id);
    console.log(`${id}  status=${meta.status ?? "?"} msgs=${meta.messageCount}  ${meta.task?.slice(0, 80) ?? ""}`);
  }
  if (ids.length > 30) console.log(`... and ${ids.length - 30} more`);
}

async function cmdCost(store: SessionStore, config: ReturnType<typeof loadConfig>, args: string[]): Promise<void> {
  const schedules = await loadPriceSchedules(config.priceSchedulePath);
  const sessionFlag = args.indexOf("--session");
  const todayFlag = args.includes("--today");
  const specific = sessionFlag >= 0 ? args[sessionFlag + 1] : (args.find(a => !a.startsWith("--")));

  const ids = specific ? [specific] : await store.list();
  const records: UsageRecord[] = [];
  const perSession = new Map<string, UsageRecord[]>();
  for (const id of ids) {
    const usage = await store.getUsage(id);
    const recs = usage.map(u => ({ at: u.at, model: u.model, latencyMs: u.latencyMs, usage: u.usage }));
    perSession.set(id, recs);
    records.push(...recs);
  }

  const filtered = todayFlag
    ? records.filter(r => r.at.startsWith(new Date().toISOString().slice(0, 10)))
    : records;

  if (specific) {
    const recs = perSession.get(specific) ?? [];
    console.log(formatSummary(summarizeUsage(specific, recs, schedules)));
    return;
  }
  if (todayFlag) {
    const today = new Date().toISOString().slice(0, 10);
    console.log(`Usage for ${today}:`);
    console.log(formatSummary(summarizeUsage(`today(${today})`, filtered, schedules)));
    return;
  }
  console.log(formatSummary(summarizeUsage("all-sessions", filtered, schedules)));
}

async function cmdUsage(store: SessionStore, config: ReturnType<typeof loadConfig>, args: string[]): Promise<void> {
  const id = args[0];
  const ids = id ? [id] : await store.list();
  if (!ids.length) { console.log("No sessions with usage."); return; }
  const schedules = await loadPriceSchedules(config.priceSchedulePath);
  for (const sid of ids) {
    const usage = await store.getUsage(sid);
    if (!usage.length) continue;
    const recs = usage.map(u => ({ at: u.at, model: u.model, latencyMs: u.latencyMs, usage: u.usage }));
    console.log(formatSummary(summarizeUsage(sid, recs, schedules)));
    console.log("");
  }
}

async function main(): Promise<void> {
  let [command, ...args] = process.argv.slice(2);
  if (command === "--help" || command === "-h") return help();

  const config = loadConfig();
  const store = new SessionStore(config.workspace);

  // Headless process mode: `deepforge` with no TTY stdin and DEEPFORGE_TASK
  // set behaves like `deepforge run` (used by process supervisors).
  const envTask = process.env.DEEPFORGE_TASK;
  const envCommand = process.env.DEEPFORGE_COMMAND;
  if ((!command || command === "chat") && envTask && !stdin.isTTY) {
    command = envCommand === "resume" ? "resume" : "run";
    args = envCommand === "resume"
      ? [process.env.DEEPFORGE_SESSION_ID ?? "", ...(envTask ? [envTask] : [])].filter(Boolean)
      : [envTask];
  }

  // Bare `deepforge` or `deepforge chat` starts the interactive REPL.
  if (!command || command === "chat") {
    const gate = new PermissionGate(config.permissions);
    const { runRepl } = await import("./repl.js");
    return runRepl({
      config,
      store,
      gate,
      newSessionId,
      createAgent: overrides => createAgent(config, store, askApproval, overrides.autoYes ?? false, {
        ...(overrides.model !== undefined ? { model: overrides.model } : {}),
        gate: overrides.gate ?? gate,
        ...(overrides.schedules ? { schedules: overrides.schedules } : {})
      })
    });
  }

  if (command === "init") return cmdInit(config);
  if (command === "doctor") return cmdDoctor(config);
  if (command === "sessions") return cmdSessions(store);
  if (command === "usage") return cmdUsage(store, config, args);
  if (command === "cost") return cmdCost(store, config, args);

  if (command === "run") {
    const resumeIdx = args.indexOf("--resume");
    const sessionIdx = args.indexOf("--session");
    const resumeId = resumeIdx >= 0 ? args[resumeIdx + 1] : undefined;
    // Precedence: CLI flag > DEEPFORGE_SESSION_ID env.
    const givenId = (sessionIdx >= 0 ? args[sessionIdx + 1] : undefined) ?? process.env.DEEPFORGE_SESSION_ID;
    const autoYes = args.includes("--yes") || args.includes("-y")
      || process.env.DEEPFORGE_YES === "1" || process.env.DEEPFORGE_YES === "true";
    const skip = new Set<number>();
    for (const [i, a] of args.entries()) {
      if (a === "--resume" || a === "--session" || a === "--yes" || a === "-y") skip.add(i);
      if ((a === "--resume" || a === "--session") && args[i + 1]) skip.add(i + 1);
    }
    // CLI positional task > DEEPFORGE_TASK env.
    const task = args.filter((_, i) => !skip.has(i)).join(" ").trim() || envTask || "";
    const sessionId = resumeId ?? givenId ?? newSessionId();
    // --session/--resume continue an existing session; a fresh id starts new.
    const hasHistory = (await store.getMessages(sessionId)).length > 0;
    console.log(`DeepForge | model=${config.model || "?"} | workspace=${config.workspace}`);
    console.log(`Session: ${sessionId}${hasHistory ? " (resumed)" : ""}`);
    const status = await runAgent(config, store, task || undefined, sessionId, hasHistory || resumeId !== undefined || resumeIdx >= 0, autoYes);
    process.exitCode = EXIT_CODES[status];
    return;
  }

  if (command === "resume") {
    const [sessionId, ...rest] = args;
    const sid = sessionId || process.env.DEEPFORGE_SESSION_ID;
    if (!sid) throw new Error("Usage: deepforge resume <session-id> [task...]");
    const task = rest.join(" ").trim() || envTask || "";
    const status = await runAgent(config, store, task || undefined, sid, true, process.env.DEEPFORGE_YES === "1" || process.env.DEEPFORGE_YES === "true");
    process.exitCode = EXIT_CODES[status];
    return;
  }

  if (command === "session") {
    const [sub, sessionId] = args;
    if (!sub || !sessionId) throw new Error("Usage: deepforge session <show|export> <session-id>");
    if (sub === "show") {
      const meta = await store.summarize(sessionId);
      const { corruptLines } = await store.read(sessionId);
      console.log(JSON.stringify({ ...meta, corruptLines }, null, 2));
      return;
    }
    if (sub === "export") {
      console.log(await store.exportSession(sessionId));
      return;
    }
    throw new Error(`Unknown session subcommand: ${sub}`);
  }

  help();
}

main().catch(error => {
  if (error instanceof SessionLockError) {
    console.error(`DeepForge: ${error.message}`);
    process.exitCode = EXIT_CODES.lock_conflict;
    return;
  }
  console.error(`DeepForge error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = EXIT_CODES.usage_error;
});

import readline from "node:readline";
import { stdin, stdout } from "node:process";
import crypto from "node:crypto";
import type { AppConfig } from "./config.js";
import type { SessionStore } from "./storage/session-store.js";
import type { Agent } from "./runtime/agent.js";
import type { PermissionGate } from "./runtime/permissions.js";
import type { PermissionCategory, PermissionPolicy } from "./types.js";
import { loadPriceSchedules } from "./usage/pricing.js";
import type { PriceFile } from "./usage/pricing.js";
import { summarizeUsage, formatSummary } from "./usage/report.js";

export interface ReplDeps {
  config: AppConfig;
  store: SessionStore;
  createAgent: (overrides: { model?: string; autoYes?: boolean; gate?: PermissionGate; schedules?: PriceFile["schedules"] }) => Agent;
  gate: PermissionGate;
  newSessionId: () => string;
}

const HELP = `Commands:
  /help              show this help
  /model [name]      show or set model for this session
  /status            show session status and usage
  /permissions       show permission policies
  /permissions <read|write|execute|destructive|network> <deny|ask|allow|session>
  /toolperm <tool> <deny|ask|allow|session>   per-tool override
  /budget [usd|tokens|off]   show or set budget (e.g. /budget 0.5 or /budget tokens 100000)
  /cost              show usage/cost for current session
  /sessions          list sessions
  /resume <id>       switch to another session
  /new               start a new session
  /yes               auto-approve all tools for this session
  /exit, /quit       leave
Anything else is sent to the agent as a task.`;

export async function runRepl(deps: ReplDeps): Promise<void> {
  const { config, store, gate } = deps;
  let sessionId = deps.newSessionId();
  let sessionOverrides: { model?: string } = {};
  let autoYes = false;
  let busy = false;
  let currentAbort: AbortController | undefined;
  const replSchedules = await loadPriceSchedules(config.priceSchedulePath);

  const effectiveConfig = () => ({
    ...config,
    model: sessionOverrides.model ?? config.model,
    budget: config.budget
  });

  const rl = readline.createInterface({ input: stdin, output: stdout, prompt: "deepforge> " });
  const out = (s: string) => console.log(s);

  rl.on("SIGINT", () => {
    if (busy && currentAbort) {
      out("\nInterrupt — cancelling current run...");
      currentAbort.abort();
    } else {
      rl.close();
    }
  });
  rl.prompt();

  for await (const raw of rl) {
    const line = raw.trim();
    if (!line) { rl.prompt(); continue; }
    if (busy) { out("Agent is still working — wait or press Ctrl+C to cancel."); rl.prompt(); continue; }

    if (line.startsWith("/")) {
      const [cmd, ...rest] = line.slice(1).split(/\s+/);
      const arg = rest.join(" ").trim();
      switch (cmd) {
        case "help": out(HELP); break;
        case "exit": case "quit": rl.close(); return;
        case "new":
          sessionId = deps.newSessionId();
          sessionOverrides = {};
          autoYes = false;
          out(`New session: ${sessionId}`);
          break;
        case "resume": {
          if (!arg) { out("Usage: /resume <session-id>"); break; }
          sessionId = arg;
          out(`Resumed session: ${sessionId}`);
          break;
        }
        case "sessions": {
          const ids = await store.list();
          out(ids.length ? ids.slice(0, 20).join("\n") : "No sessions.");
          break;
        }
        case "model": {
          if (!arg) { out(`Model: ${effectiveConfig().model || "(unset — set DEEPSEEK_MODEL)"}`); break; }
          sessionOverrides.model = arg;
          out(`Model set to ${arg} for this session.`);
          break;
        }
        case "status": {
          const meta = await store.summarize(sessionId);
          const status = meta.status ?? "new";
          out(`Session: ${sessionId}\nStatus: ${status}\nModel: ${effectiveConfig().model}\nTask: ${meta.task ?? "(none)"}\nMessages: ${meta.messageCount}`);
          break;
        }
        case "permissions": {
          if (!arg) {
            const p = gate.config.policies;
            out(`Policies: read=${p.read} write=${p.write} execute=${p.execute} destructive=${p.destructive} network=${p.network}`);
            const tools = Object.entries(gate.config.toolPolicies);
            if (tools.length) out(`Tool overrides: ${tools.map(([k, v]) => `${k}=${v}`).join(", ")}`);
            break;
          }
          const parts = arg.split(/\s+/);
          const cat = parts[0] ?? "";
          const pol = parts[1] ?? "";
          if (!isCategory(cat) || !isPolicy(pol)) { out("Usage: /permissions <category> <deny|ask|allow|session>"); break; }
          gate.config.policies[cat] = pol;
          out(`Permission ${cat} = ${pol}`);
          break;
        }
        case "toolperm": {
          const [tool, pol] = arg.split(/\s+/);
          if (!tool || !isPolicy(pol ?? "")) { out("Usage: /toolperm <tool-name> <deny|ask|allow|session>"); break; }
          gate.config.toolPolicies[tool] = pol as PermissionPolicy;
          out(`Tool ${tool} = ${pol}`);
          break;
        }
        case "budget": {
          if (!arg || arg === "off") { out(`Budget: ${JSON.stringify(config.budget)}`); break; }
          if (arg === "tokens") { out("Usage: /budget tokens <n>"); break; }
          const n = Number(arg);
          if (Number.isFinite(n) && n > 0) {
            config.budget = { maxCostUsd: n };
            out(`Budget set to $${n} for agent runs (this process).`);
          } else {
            out("Usage: /budget <usd>  e.g. /budget 0.50   (env DEEPFORGE_BUDGET_* for persistent)");
          }
          break;
        }
        case "cost": {
          const usage = await store.getUsage(sessionId);
          if (!usage.length) { out("No usage recorded for this session."); break; }
          const schedules = await loadPriceSchedules(config.priceSchedulePath);
          const recs = usage.map(u => ({ at: u.at, model: u.model, latencyMs: u.latencyMs, usage: u.usage }));
          out(formatSummary(summarizeUsage(sessionId, recs, schedules)));
          break;
        }
        case "yes":
          autoYes = true;
          for (const c of ["read", "write", "execute", "destructive", "network"] as PermissionCategory[]) {
            gate.config.policies[c] = "allow";
          }
          out("Auto-approve enabled for this session.");
          break;
        default:
          out(`Unknown command: /${cmd}\n${HELP}`);
      }
      rl.prompt();
      continue;
    }

    // Regular input = task for the agent.
    busy = true;
    currentAbort = new AbortController();
    try {
      const cfg = effectiveConfig();
      const agent = deps.createAgent({ model: cfg.model, autoYes, gate, schedules: replSchedules });
      const isFirst = (await store.summarize(sessionId)).messageCount === 0;
      const result = await agent.run(line, sessionId, !isFirst, currentAbort.signal);
      out(`\n[${result.status}] turns=${result.turnsUsed} toolCalls=${result.toolCallsUsed}`);
      out(result.answer);
    } catch (error) {
      out(`Error: ${error instanceof Error ? error.message : String(error)}`);
    } finally {
      busy = false;
      currentAbort = undefined;
      rl.prompt();
    }
  }
}

function isCategory(s: string): s is PermissionCategory {
  return ["read", "write", "execute", "destructive", "network"].includes(s);
}
function isPolicy(s: string): s is PermissionPolicy {
  return ["deny", "ask", "allow", "session"].includes(s);
}

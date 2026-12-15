#!/usr/bin/env node
import crypto from "node:crypto";
import readline from "node:readline/promises";
import { stdin, stdout } from "node:process";
import { loadConfig } from "./config.js";
import { DeepSeekProvider } from "./provider/deepseek.js";
import { SessionStore } from "./storage/session-store.js";
import { createWorkspaceTools } from "./tools/workspace-tools.js";
import { Agent } from "./runtime/agent.js";

function help(): void {
  console.log(`DeepForge 0.1.0-dev

Usage:
  deepforge init
  deepforge doctor
  deepforge run <task>
  deepforge sessions
  deepforge --help

Environment:
  DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL
  DEEPFORGE_WORKSPACE, DEEPFORGE_MAX_TURNS
`);
}

async function askApproval(description: string): Promise<boolean> {
  const rl = readline.createInterface({ input: stdin, output: stdout });
  try {
    const answer = await rl.question(`\n[approval required] ${description}\nAllow? [y/N] `);
    return answer.trim().toLowerCase() === "y";
  } finally {
    rl.close();
  }
}

async function main(): Promise<void> {
  const [command, ...args] = process.argv.slice(2);
  if (!command || command === "--help" || command === "-h") return help();

  const config = loadConfig();
  const store = new SessionStore(config.workspace);

  if (command === "init") {
    console.log(`DeepForge workspace: ${config.workspace}`);
    console.log("Create .env from .env.example and set DEEPSEEK_API_KEY and DEEPSEEK_MODEL.");
    return;
  }

  if (command === "doctor") {
    console.log(`Node: ${process.version}`);
    console.log(`Workspace: ${config.workspace}`);
    console.log(`API key: ${config.apiKey ? "configured" : "MISSING"}`);
    console.log(`Base URL: ${config.baseUrl}`);
    console.log(`Model: ${config.model || "MISSING"}`);
    console.log(`Git: checking...`);
    return;
  }

  if (command === "sessions") {
    const sessions = await store.list();
    console.log(sessions.length ? sessions.join("\n") : "No sessions.");
    return;
  }

  if (command === "run") {
    const task = args.join(" ").trim();
    if (!task) throw new Error("Usage: deepforge run <task>");
    if (!config.model) throw new Error("DEEPSEEK_MODEL is missing.");
    const sessionId = `${new Date().toISOString().replace(/[:.]/g, "-")}-${crypto.randomBytes(3).toString("hex")}`;
    console.log(`DeepForge | model=${config.model} | workspace=${config.workspace}`);
    console.log(`Session: ${sessionId}`);
    const provider = new DeepSeekProvider(config.apiKey, config.baseUrl, config.timeoutMs);
    const agent = new Agent(provider, store, createWorkspaceTools(), {
      model: config.model,
      maxTurns: config.maxTurns,
      maxOutputTokens: config.maxOutputTokens,
      workspace: config.workspace,
      maxToolOutputChars: config.maxToolOutputChars,
      approve: askApproval
    });
    const answer = await agent.run(task, sessionId);
    console.log("\n" + answer);
    console.log(`\nSession saved: ${sessionId}`);
    return;
  }

  if (command === "cost") {
    console.log("Usage ledger inspection is scheduled for M1; records are stored in .deepforge/sessions.");
    return;
  }

  help();
}

main().catch(error => {
  console.error(`DeepForge error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

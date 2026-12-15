import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { PermissionCategory, Tool, ToolContext, ToolResult } from "../types.js";
import { validateArgs } from "./schema.js";

const execFileAsync = promisify(execFile);

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n...[output truncated]` : value;
}

function fail(error: unknown): ToolResult {
  return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) };
}

/** Heuristics for commands that can destroy data or reach outside the machine. */
const DESTRUCTIVE_PATTERNS: RegExp[] = [
  /\brm\s+(-[a-zA-Z]*[rf][a-zA-Z]*\s+)+/i,
  /\bdel\s+\/[sq]/i,
  /\brmdir\s+\/[sq]/i,
  /\bformat\s+[a-z]:/i,
  /\bgit\s+push\b[^|;]*(--force|-f\b)/i,
  /\bgit\s+reset\s+--hard/i,
  /\bgit\s+clean\s+-[a-zA-Z]*f/i,
  /\b(shutdown|reboot|halt|poweroff)\b/i,
  /\b(curl|wget|iwr|irm)\b[^|;]*\|\s*(sudo\s+)?(ba)?sh\b/i,
  /\bnpm\s+publish\b/i,
  /\bdocker\s+(rm|rmi|system\s+prune|volume\s+rm)\b/i,
  /\breg\s+(delete|add)\b/i
];

const NETWORK_PATTERNS: RegExp[] = [
  /\b(curl|wget|iwr|irm|ssh|scp|sftp|ftp|nc|ncat)\b/i,
  /\bgit\s+(push|pull|fetch|clone)\b/i,
  /\bnpm\s+(install|publish|update)\b/i,
  /\bpip\s+install\b/i,
  /\byarn\s+add\b/i,
  /\bInvoke-WebRequest\b/i,
  /\bStart-BitsTransfer\b/i
];

export function classifyCommand(command: string): PermissionCategory {
  if (DESTRUCTIVE_PATTERNS.some(p => p.test(command))) return "destructive";
  if (NETWORK_PATTERNS.some(p => p.test(command))) return "network";
  return "execute";
}

export function createCommandTools(): Tool[] {
  const runCommand: Tool = {
    category: "execute",
    categoryFor: args => classifyCommand(String((args as { command?: string }).command ?? "")),
    definition: {
      type: "function",
      function: {
        name: "run_command",
        description:
          "Run a shell command inside the workspace. Uses the platform shell " +
          "(PowerShell on Windows, sh elsewhere). Subject to approval and a time limit. " +
          "Prefer read-only commands for inspection; mutating commands need approval.",
        parameters: {
          type: "object",
          properties: {
            command: { type: "string", description: "Shell command line to execute", maxLength: 4000 },
            timeout_seconds: { type: "integer", minimum: 1, maximum: 600, description: "Override timeout (default from config)" }
          },
          required: ["command"],
          additionalProperties: false
        }
      }
    },
    summarize: args => `Run: ${(args as { command: string }).command}`,
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(runCommand.definition.function.parameters, args);
        const input = args as { command: string; timeout_seconds?: number };
        const timeoutMs = Math.min(
          (input.timeout_seconds ?? Math.ceil((context.maxCommandSeconds ?? 120))) * 1000,
          600_000
        );
        const isWindows = process.platform === "win32";
        const shell = isWindows ? (process.env.ComSpec ?? "cmd.exe") : "/bin/sh";
        const shellArgs = isWindows ? ["/d", "/s", "/c", input.command] : ["-c", input.command];

        const result = await execFileAsync(shell, shellArgs, {
          cwd: context.workspace,
          timeout: timeoutMs,
          windowsHide: true,
          maxBuffer: 2 * 1024 * 1024,
          env: { ...process.env }
        });
        const out = [result.stdout, result.stderr].filter(Boolean).join("\n");
        return {
          ok: true,
          output: truncate(`exit=0\n${out || "(no output)"}`, context.maxOutputChars)
        };
      } catch (error) {
        const err = error as { stdout?: string; stderr?: string; code?: number | string; killed?: boolean; message?: string };
        const out = [err.stdout, err.stderr].filter(Boolean).join("\n");
        const exitInfo = err.killed ? "TIMEOUT" : `exit=${err.code ?? "?"}`;
        return {
          ok: false,
          output: truncate(`${exitInfo}\n${out}`, context.maxOutputChars),
          error: err.message ?? String(error)
        };
      }
    }
  };

  return [runCommand];
}

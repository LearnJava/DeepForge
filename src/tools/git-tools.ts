import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Tool, ToolContext, ToolResult } from "../types.js";
import { validateArgs } from "./schema.js";

const execFileAsync = promisify(execFile);

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n...[output truncated]` : value;
}

function fail(error: unknown): ToolResult {
  return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) };
}

async function runGit(context: ToolContext, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync("git", args, {
    cwd: context.workspace,
    timeout: 15_000,
    windowsHide: true,
    maxBuffer: 4 * 1024 * 1024
  });
  return stdout;
}

export function createGitTools(): Tool[] {
  const gitStatus: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "git_status",
        description: "Show git status (branch + short status) in the workspace repository.",
        parameters: { type: "object", properties: {}, additionalProperties: false }
      }
    },
    summarize: () => "Show git status",
    async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const output = await runGit(context, ["status", "--short", "--branch"]);
        return { ok: true, output: truncate(output || "(clean)", context.maxOutputChars) };
      } catch (error) {
        return fail(error);
      }
    }
  };

  const gitDiff: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "git_diff",
        description:
          "Show git changes. Modes: unstaged (default), staged, or a specific file path. " +
          "stat=true returns only --stat summary.",
        parameters: {
          type: "object",
          properties: {
            staged: { type: "boolean", description: "Show staged (cached) changes" },
            path: { type: "string", description: "Limit diff to a workspace-relative path" },
            stat: { type: "boolean", description: "Return only diffstat summary" }
          },
          additionalProperties: false
        }
      }
    },
    summarize: args => {
      const a = args as { staged?: boolean; path?: string; stat?: boolean };
      return `git diff${a.staged ? " --cached" : ""}${a.stat ? " --stat" : ""}${a.path ? ` ${a.path}` : ""}`;
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(gitDiff.definition.function.parameters, args ?? {});
        const input = (args ?? {}) as { staged?: boolean; path?: string; stat?: boolean };
        const argv = ["diff"];
        if (input.staged) argv.push("--cached");
        if (input.stat) argv.push("--stat");
        else argv.push("--no-color", "--unified=3");
        if (input.path) argv.push("--", input.path);
        const output = await runGit(context, argv);
        return { ok: true, output: truncate(output || "(no changes)", context.maxOutputChars) };
      } catch (error) {
        return fail(error);
      }
    }
  };

  return [gitStatus, gitDiff];
}

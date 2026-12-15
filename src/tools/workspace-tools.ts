import fs from "node:fs/promises";
import path from "node:path";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import type { Tool, ToolContext, ToolResult } from "../types.js";

const execFileAsync = promisify(execFile);

function resolveInside(workspace: string, requested: string): string {
  const root = path.resolve(workspace);
  const target = path.resolve(root, requested);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error("Path escapes the configured workspace.");
  }
  return target;
}

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n...[output truncated]` : value;
}

export function createWorkspaceTools(): Tool[] {
  const listFiles: Tool = {
    requiresApproval: false,
    definition: {
      type: "function",
      function: {
        name: "list_files",
        description: "List files under a workspace-relative directory. Ignores common generated directories.",
        parameters: {
          type: "object",
          properties: { path: { type: "string", description: "Relative directory, default '.'" } },
          additionalProperties: false
        }
      }
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const input = (args ?? {}) as { path?: string };
        const target = resolveInside(context.workspace, input.path ?? ".");
        const entries = await fs.readdir(target, { withFileTypes: true });
        const ignored = new Set([".git", "node_modules", "target", "dist", ".deepforge"]);
        const output = entries.filter(entry => !ignored.has(entry.name))
          .map(entry => `${entry.isDirectory() ? "d" : "f"} ${entry.name}`).join("\n");
        return { ok: true, output: truncate(output || "(empty)", context.maxOutputChars) };
      } catch (error) {
        return { ok: false, output: "", error: String(error) };
      }
    }
  };

  const readFile: Tool = {
    requiresApproval: false,
    definition: {
      type: "function",
      function: {
        name: "read_file",
        description: "Read a UTF-8 text file inside the workspace. Maximum 200 KB.",
        parameters: {
          type: "object",
          properties: { path: { type: "string" } },
          required: ["path"],
          additionalProperties: false
        }
      }
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const input = args as { path: string };
        const target = resolveInside(context.workspace, input.path);
        const stat = await fs.stat(target);
        if (!stat.isFile() || stat.size > 200_000) throw new Error("Not a file or exceeds 200 KB read limit.");
        const output = await fs.readFile(target, "utf8");
        return { ok: true, output: truncate(output, context.maxOutputChars) };
      } catch (error) {
        return { ok: false, output: "", error: String(error) };
      }
    }
  };

  const gitStatus: Tool = {
    requiresApproval: false,
    definition: {
      type: "function",
      function: { name: "git_status", description: "Show git status in short format.", parameters: { type: "object", properties: {}, additionalProperties: false } }
    },
    async execute(_args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const { stdout } = await execFileAsync("git", ["status", "--short", "--branch"], {
          cwd: context.workspace, timeout: 10_000, windowsHide: true
        });
        return { ok: true, output: truncate(stdout, context.maxOutputChars) };
      } catch (error) {
        return { ok: false, output: "", error: String(error) };
      }
    }
  };

  const writeFile: Tool = {
    requiresApproval: true,
    definition: {
      type: "function",
      function: {
        name: "write_file",
        description: "Write UTF-8 text to a workspace-relative file. Requires user approval.",
        parameters: {
          type: "object",
          properties: { path: { type: "string" }, content: { type: "string" } },
          required: ["path", "content"],
          additionalProperties: false
        }
      }
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const input = args as { path: string; content: string };
        const target = resolveInside(context.workspace, input.path);
        const approved = await context.approve(`Write ${input.path} (${input.content.length} characters)`);
        if (!approved) return { ok: false, output: "", error: "User denied write operation." };
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, input.content, "utf8");
        return { ok: true, output: `Wrote ${input.path}` };
      } catch (error) {
        return { ok: false, output: "", error: String(error) };
      }
    }
  };

  return [listFiles, readFile, gitStatus, writeFile];
}

import fs from "node:fs/promises";
import path from "node:path";
import type { Tool, ToolContext, ToolResult } from "../types.js";
import { isIgnoredName, isSensitivePath, resolveInside } from "./paths.js";
import { validateArgs } from "./schema.js";

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n...[output truncated]` : value;
}

function fail(error: unknown): ToolResult {
  return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) };
}

const MAX_LIST_ENTRIES = 500;
const MAX_SEARCH_FILE_BYTES = 1_000_000;
const MAX_SEARCH_RESULTS = 100;

export function createFsTools(): Tool[] {
  const listFiles: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "list_files",
        description:
          "Recursively list files under a workspace-relative directory as a compact tree. " +
          "Ignores .git, node_modules, dist and other generated directories.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string", description: "Relative directory, default '.'" },
            depth: { type: "integer", description: "Max tree depth, default 4, max 10", minimum: 1, maximum: 10 },
            include_ignored: { type: "boolean", description: "Include normally ignored directories" }
          },
          additionalProperties: false
        }
      }
    },
    summarize: args => `List files in ${(args as { path?: string }).path ?? "."}`,
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(listFiles.definition.function.parameters, args ?? {});
        const input = (args ?? {}) as { path?: string; depth?: number; include_ignored?: boolean };
        const root = await resolveInside(context.workspace, input.path ?? ".");
        const maxDepth = Math.min(input.depth ?? 4, 10);
        const ignored = input.include_ignored ? new Set<string>() : undefined;
        const lines: string[] = [];
        let count = 0;
        let truncated = false;

        const walk = async (dir: string, rel: string, depth: number): Promise<void> => {
          if (truncated) return;
          const entries = await fs.readdir(dir, { withFileTypes: true });
          entries.sort((a, b) => (Number(b.isDirectory()) - Number(a.isDirectory())) || a.name.localeCompare(b.name));
          for (const entry of entries) {
            if (count >= MAX_LIST_ENTRIES) { truncated = true; return; }
            if (!input.include_ignored && isIgnoredName(entry.name)) continue;
            const childRel = rel ? `${rel}/${entry.name}` : entry.name;
            if (entry.isDirectory()) {
              lines.push(`${"  ".repeat(depth)}${entry.name}/`);
              count++;
              if (depth < maxDepth) await walk(path.join(dir, entry.name), childRel, depth + 1);
            } else if (entry.isFile() || entry.isSymbolicLink()) {
              lines.push(`${"  ".repeat(depth)}${entry.name}`);
              count++;
            }
          }
        };

        await walk(root, "", 0);
        if (truncated) lines.push(`...[listing truncated at ${MAX_LIST_ENTRIES} entries]`);
        return { ok: true, output: truncate(lines.join("\n") || "(empty)", context.maxOutputChars) };
      } catch (error) {
        return fail(error);
      }
    }
  };

  const readFile: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "read_file",
        description:
          "Read a UTF-8 text file inside the workspace. Supports 1-based line ranges via offset/limit, " +
          "or a symbol name to narrow the read to that indexed symbol. " +
          "Binary files and files over the size limit are rejected.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string" },
            offset: { type: "integer", description: "1-based start line", minimum: 1 },
            limit: { type: "integer", description: "Max lines to return", minimum: 1, maximum: 2000 },
            symbol: { type: "string", description: "Narrow to an indexed symbol definition" }
          },
          required: ["path"],
          additionalProperties: false
        }
      }
    },
    summarize: args => `Read ${(args as { path: string }).path}`,
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(readFile.definition.function.parameters, args);
        const input = args as { path: string; offset?: number; limit?: number };
        if (isSensitivePath(input.path)) throw new Error("Refusing to read a sensitive file (credentials/secrets are not exposed to the model).");
        const target = await resolveInside(context.workspace, input.path);
        const stat = await fs.stat(target);
        const maxBytes = context.maxFileBytes ?? 200_000;
        if (!stat.isFile()) throw new Error("Not a regular file.");
        if (stat.size > maxBytes) {
          throw new Error(`File exceeds ${maxBytes} byte read limit (${stat.size} bytes). Use offset/limit on a smaller file or search_text.`);
        }
        const raw = await fs.readFile(target);
        if (raw.includes(0)) throw new Error("Binary file detected; refusing to read as text.");
        let text = raw.toString("utf8");
        const offset = input.offset ?? 1;
        const limit = input.limit;
        if (offset > 1 || limit !== undefined) {
          const lines = text.split("\n");
          const slice = lines.slice(offset - 1, limit !== undefined ? offset - 1 + limit : undefined);
          text = slice.map((line, i) => `${offset + i}\t${line}`).join("\n");
          if (offset - 1 + slice.length < lines.length) {
            text += `\n...[${lines.length - (offset - 1 + slice.length)} more lines]`;
          }
        }
        return { ok: true, output: truncate(text, context.maxOutputChars) };
      } catch (error) {
        return fail(error);
      }
    }
  };

  const searchText: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "search_text",
        description:
          "Search file contents inside the workspace. Returns file:line matches with optional context lines. " +
          "Set regex=true for regular expressions. Respects ignored directories.",
        parameters: {
          type: "object",
          properties: {
            query: { type: "string", description: "Text or regex to search for" },
            path: { type: "string", description: "Subdirectory to search, default '.'" },
            regex: { type: "boolean", description: "Treat query as a regular expression" },
            case_sensitive: { type: "boolean" },
            context_lines: { type: "integer", minimum: 0, maximum: 10, description: "Context lines around each match" },
            max_results: { type: "integer", minimum: 1, maximum: MAX_SEARCH_RESULTS }
          },
          required: ["query"],
          additionalProperties: false
        }
      }
    },
    summarize: args => `Search "${(args as { query: string }).query}"`,
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(searchText.definition.function.parameters, args);
        const input = args as {
          query: string; path?: string; regex?: boolean; case_sensitive?: boolean;
          context_lines?: number; max_results?: number;
        };
        const root = await resolveInside(context.workspace, input.path ?? ".");
        const flags = input.case_sensitive ? "" : "i";
        const pattern = input.regex ? new RegExp(input.query, flags) : new RegExp(escapeRegExp(input.query), flags);
        const ctxLines = Math.min(input.context_lines ?? 0, 10);
        const maxResults = Math.min(input.max_results ?? 50, MAX_SEARCH_RESULTS);

        const matches: string[] = [];
        let resultCount = 0;
        let filesScanned = 0;

        const walk = async (dir: string): Promise<void> => {
          if (resultCount >= maxResults) return;
          const entries = await fs.readdir(dir, { withFileTypes: true });
          for (const entry of entries) {
            if (resultCount >= maxResults) return;
            if (isIgnoredName(entry.name)) continue;
            const full = path.join(dir, entry.name);
            if (entry.isDirectory()) {
              await walk(full);
            } else if (entry.isFile()) {
              const relForCheck = path.relative(context.workspace, full).split(path.sep).join("/");
              if (isSensitivePath(relForCheck)) continue;
              const stat = await fs.stat(full);
              if (stat.size > MAX_SEARCH_FILE_BYTES || stat.size === 0) continue;
              filesScanned++;
              const text = await fs.readFile(full, "utf8");
              if (text.includes("\0")) continue; // binary
              const lines = text.split("\n");
              for (let i = 0; i < lines.length && resultCount < maxResults; i++) {
                pattern.lastIndex = 0;
                if (pattern.test(lines[i]!)) {
                  const rel = path.relative(context.workspace, full).split(path.sep).join("/");
                  const start = Math.max(0, i - ctxLines);
                  const end = Math.min(lines.length - 1, i + ctxLines);
                  for (let j = start; j <= end && resultCount < maxResults; j++) {
                    const marker = j === i ? ">" : " ";
                    matches.push(`${marker} ${rel}:${j + 1}: ${lines[j]}`);
                    resultCount++;
                  }
                }
              }
            }
          }
        };

        await walk(root);
        const header = `(${resultCount} match line(s) in ${filesScanned} file(s)${resultCount >= maxResults ? ", truncated" : ""})`;
        return { ok: true, output: truncate(`${header}\n${matches.join("\n")}`, context.maxOutputChars) };
      } catch (error) {
        return fail(error);
      }
    }
  };

  return [listFiles, readFile, searchText];
}

function escapeRegExp(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

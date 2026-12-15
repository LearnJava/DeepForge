import fs from "node:fs/promises";
import path from "node:path";
import type { Tool, ToolContext, ToolResult } from "../types.js";
import { resolveInside } from "./paths.js";
import { validateArgs } from "./schema.js";

function truncate(value: string, max: number): string {
  return value.length > max ? `${value.slice(0, max)}\n...[output truncated]` : value;
}

function fail(error: unknown): ToolResult {
  return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) };
}

/**
 * Cheap unified-style preview: common prefix/suffix lines are collapsed,
 * changed middle is shown with - / + markers. Not a full diff algorithm —
 * intended for human approval preview only.
 */
export function previewChange(oldText: string | null, newText: string, maxLines = 60): string {
  if (oldText === null) {
    const lines = newText.split("\n");
    const shown = lines.slice(0, maxLines).map(l => `+ ${l}`);
    if (lines.length > maxLines) shown.push(`... (${lines.length - maxLines} more lines)`);
    return `New file, ${lines.length} line(s):\n${shown.join("\n")}`;
  }
  const oldLines = oldText.split("\n");
  const newLines = newText.split("\n");
  let prefix = 0;
  while (prefix < oldLines.length && prefix < newLines.length && oldLines[prefix] === newLines[prefix]) prefix++;
  let suffix = 0;
  while (
    suffix < oldLines.length - prefix &&
    suffix < newLines.length - prefix &&
    oldLines[oldLines.length - 1 - suffix] === newLines[newLines.length - 1 - suffix]
  ) suffix++;

  const oldMid = oldLines.slice(prefix, oldLines.length - suffix);
  const newMid = newLines.slice(prefix, newLines.length - suffix);
  const out: string[] = [];
  if (prefix > 0) out.push(`  ... ${prefix} unchanged line(s) above`);
  for (const l of oldMid.slice(0, 30)) out.push(`- ${l}`);
  if (oldMid.length > 30) out.push(`- ... (${oldMid.length - 30} more removed line(s))`);
  for (const l of newMid.slice(0, 30)) out.push(`+ ${l}`);
  if (newMid.length > 30) out.push(`+ ... (${newMid.length - 30} more added line(s))`);
  if (suffix > 0) out.push(`  ... ${suffix} unchanged line(s) below`);
  return out.join("\n");
}

async function backupFile(workspace: string, target: string): Promise<string | undefined> {
  try {
    const stat = await fs.stat(target);
    if (!stat.isFile()) return undefined;
    const rel = path.relative(workspace, target);
    const stamp = new Date().toISOString().replace(/[:.]/g, "-");
    const backupPath = path.join(workspace, ".deepforge", "backups", stamp, rel);
    await fs.mkdir(path.dirname(backupPath), { recursive: true });
    await fs.copyFile(target, backupPath);
    return path.relative(workspace, backupPath).split(path.sep).join("/");
  } catch {
    return undefined;
  }
}

export interface EditBlock {
  path: string;
  old_text: string;
  new_text: string;
  replace_all?: boolean;
}

export function createWriteTools(): Tool[] {
  const writeFile: Tool = {
    category: "write",
    definition: {
      type: "function",
      function: {
        name: "write_file",
        description:
          "Write UTF-8 text to a workspace-relative file, creating parent directories. " +
          "Overwrites are backed up under .deepforge/backups/ first. Requires approval.",
        parameters: {
          type: "object",
          properties: {
            path: { type: "string" },
            content: { type: "string", maxLength: 1_000_000 }
          },
          required: ["path", "content"],
          additionalProperties: false
        }
      }
    },
    summarize: args => {
      const a = args as { path: string; content: string };
      return `Write ${a.path} (${a.content.length} chars)`;
    },
    async preview(args, context) {
      const a = args as { path: string; content: string };
      try {
        const target = await resolveInside(context.workspace, a.path);
        const old = await fs.readFile(target, "utf8").catch(() => null);
        return previewChange(old, a.content);
      } catch {
        return undefined;
      }
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(writeFile.definition.function.parameters, args);
        const input = args as { path: string; content: string };
        const target = await resolveInside(context.workspace, input.path);
        const existed = await fs.stat(target).then(s => s.isFile()).catch(() => false);
        const backup = existed ? await backupFile(context.workspace, target) : undefined;
        await fs.mkdir(path.dirname(target), { recursive: true });
        await fs.writeFile(target, input.content, "utf8");
        return {
          ok: true,
          output: `Wrote ${input.path} (${input.content.length} chars)${backup ? `; backup: ${backup}` : ""}`
        };
      } catch (error) {
        return fail(error);
      }
    }
  };

  const applyPatch: Tool = {
    category: "write",
    definition: {
      type: "function",
      function: {
        name: "apply_patch",
        description:
          "Apply precise text edits to workspace files. Each edit replaces an exact occurrence " +
          "of old_text with new_text (set replace_all for every occurrence). Fails if old_text " +
          "is missing or ambiguous. All edits are validated before any file is written.",
        parameters: {
          type: "object",
          properties: {
            edits: {
              type: "array",
              items: {
                type: "object",
                properties: {
                  path: { type: "string" },
                  old_text: { type: "string", minLength: 1 },
                  new_text: { type: "string" },
                  replace_all: { type: "boolean" }
                },
                required: ["path", "old_text", "new_text"],
                additionalProperties: false
              }
            }
          },
          required: ["edits"],
          additionalProperties: false
        }
      }
    },
    summarize: args => {
      const edits = (args as { edits: EditBlock[] }).edits ?? [];
      return `Apply ${edits.length} edit(s) to ${[...new Set(edits.map(e => e.path))].join(", ")}`;
    },
    async preview(args) {
      const edits = (args as { edits: EditBlock[] }).edits ?? [];
      const lines = edits.slice(0, 10).map(e => `${e.path}: replace ${e.old_text.length} chars with ${e.new_text.length} chars`);
      if (edits.length > 10) lines.push(`... and ${edits.length - 10} more`);
      return lines.join("\n");
    },
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        validateArgs(applyPatch.definition.function.parameters, args);
        const edits = (args as { edits: EditBlock[] }).edits;
        if (!Array.isArray(edits) || edits.length === 0) throw new Error("edits must be a non-empty array.");
        if (edits.length > 50) throw new Error("Too many edits in one patch (max 50).");

        // Phase 1: resolve and validate every edit without touching files.
        const resolved: Array<{ edit: EditBlock; target: string; original: string; updated: string }> = [];
        for (const edit of edits) {
          const target = await resolveInside(context.workspace, edit.path);
          const original = await fs.readFile(target, "utf8").catch(() => null);
          if (original === null) throw new Error(`File not found or unreadable: ${edit.path}`);
          const occurrences = original.split(edit.old_text).length - 1;
          if (occurrences === 0) throw new Error(`old_text not found in ${edit.path}.`);
          if (occurrences > 1 && !edit.replace_all) {
            throw new Error(`old_text occurs ${occurrences} times in ${edit.path}; use replace_all or a more specific match.`);
          }
          const updated = edit.replace_all
            ? original.split(edit.old_text).join(edit.new_text)
            : original.replace(edit.old_text, edit.new_text);
          resolved.push({ edit, target, original, updated });
        }

        // Phase 2: back up then write. Same file may appear in multiple edits;
        // apply them sequentially against the evolving content.
        const backups: string[] = [];
        const byFile = new Map<string, typeof resolved>();
        for (const r of resolved) {
          const list = byFile.get(r.target) ?? [];
          list.push(r);
          byFile.set(r.target, list);
        }
        for (const [target, group] of byFile) {
          const backup = await backupFile(context.workspace, target);
          if (backup) backups.push(backup);
          // Re-read to include earlier edits to the same file.
          let current = await fs.readFile(target, "utf8");
          for (const r of group) {
            const occurrences = current.split(r.edit.old_text).length - 1;
            if (occurrences === 0) throw new Error(`old_text no longer matches in ${r.edit.path} after earlier edits.`);
            current = r.edit.replace_all
              ? current.split(r.edit.old_text).join(r.edit.new_text)
              : current.replace(r.edit.old_text, r.edit.new_text);
          }
          await fs.writeFile(target, current, "utf8");
        }
        const note = backups.length ? `; backups: ${backups.join(", ")}` : "";
        return { ok: true, output: `Applied ${edits.length} edit(s) across ${byFile.size} file(s)${note}` };
      } catch (error) {
        return fail(error);
      }
    }
  };

  return [writeFile, applyPatch];
}

import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { createEvidence } from "../task/store.js";
import type { Evidence } from "../task/types.js";

const execFileAsync = promisify(execFile);

export const DEFAULT_FORBIDDEN_PATHS = [".git", ".env"];
export const DEFAULT_LARGE_CHANGE_THRESHOLD = 500;

export interface DiffHunk {
  oldStart: number;
  oldLines: number;
  newStart: number;
  newLines: number;
  header: string;
  added: string[];
  removed: string[];
}

export interface ChangedFileDiff {
  path: string;
  insertions: number;
  deletions: number;
  hunks: DiffHunk[];
  inScope: boolean;
}

export interface SuspiciousChange {
  path: string;
  reason: string;
  severity: "low" | "medium" | "high";
}

export interface DiffAnalysis {
  changedFiles: ChangedFileDiff[];
  outOfScope: string[];
  suspicious: SuspiciousChange[];
  summary: string;
}

export interface DiffInspectorOptions {
  /** Files declared as changed (TaskState.changedFiles); also accepts plain paths. */
  changedFiles?: Array<{ path: string; reason?: string } | string>;
  /** Plan steps; path-like tokens in their descriptions count as in-scope. */
  plan?: Array<{ description?: string; title?: string; files?: string[] } | string>;
  /** Defaults to [".git", ".env"]. */
  forbiddenPaths?: string[];
  /** Defaults to 500 changed lines (insertions + deletions). */
  largeChangeThreshold?: number;
}

interface ParsedFile {
  path: string;
  insertions: number;
  deletions: number;
  hunks: DiffHunk[];
}

interface RawSection {
  hint: string;
  oldPath?: string;
  newPath?: string;
  hunks: DiffHunk[];
  insertions: number;
  deletions: number;
}

interface ParsedSection extends RawSection {
  path: string;
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function cleanHeaderPath(value: string): string | undefined {
  let p = value.trim();
  if (p === "/dev/null") return undefined;
  if (p.startsWith("a/") || p.startsWith("b/")) p = p.slice(2);
  if (p.startsWith("\"") && p.endsWith("\"")) p = p.slice(1, -1);
  return normalizePath(p);
}

/** Parses `git diff --unified=0` output into per-file stats and hunks. */
function parseUnifiedDiff(text: string): ParsedFile[] {
  const sections: ParsedSection[] = [];
  let section: RawSection | undefined;
  let hunk: DiffHunk | undefined;

  const finishSection = (): void => {
    if (!section) return;
    const path = section.newPath ?? section.oldPath ?? section.hint;
    if (path) {
      sections.push({ ...section, path });
    }
  };

  for (const line of text.split(/\r?\n/)) {
    if (line.startsWith("diff --git ")) {
      finishSection();
      const rest = line.slice("diff --git ".length);
      const sep = rest.indexOf(" b/");
      const hint = sep === -1 ? "" : normalizePath(rest.slice(sep + 3));
      section = { hint, hunks: [], insertions: 0, deletions: 0 };
      hunk = undefined;
      continue;
    }
    if (!section) continue;

    if (!hunk && line.startsWith("--- ")) {
      const p = cleanHeaderPath(line.slice(4));
      if (p) section.oldPath = p;
      continue;
    }
    if (!hunk && line.startsWith("+++ ")) {
      const p = cleanHeaderPath(line.slice(4));
      if (p) section.newPath = p;
      continue;
    }

    const hunkMatch = /^@@ -(\d+)(?:,(\d+))? \+(\d+)(?:,(\d+))? @@/.exec(line);
    if (hunkMatch) {
      hunk = {
        oldStart: Number(hunkMatch[1]),
        oldLines: hunkMatch[2] === undefined ? 1 : Number(hunkMatch[2]),
        newStart: Number(hunkMatch[3]),
        newLines: hunkMatch[4] === undefined ? 1 : Number(hunkMatch[4]),
        header: line,
        added: [],
        removed: []
      };
      section.hunks.push(hunk);
      continue;
    }
    if (!hunk) continue;

    if (line.startsWith("+")) {
      hunk.added.push(line.slice(1));
      section.insertions++;
    } else if (line.startsWith("-")) {
      hunk.removed.push(line.slice(1));
      section.deletions++;
    }
  }
  finishSection();

  return sections.map(s => ({
    path: s.path,
    insertions: s.insertions,
    deletions: s.deletions,
    hunks: s.hunks
  }));
}

async function runGitDiff(workspace: string, args: string[]): Promise<string> {
  const { stdout } = await execFileAsync(
    "git",
    ["diff", "--no-color", "--no-ext-diff", "--unified=0", ...args],
    { cwd: workspace, timeout: 15_000, windowsHide: true, maxBuffer: 16 * 1024 * 1024 }
  );
  return stdout;
}

function collectScope(options: DiffInspectorOptions): Set<string> | undefined {
  if (options.changedFiles === undefined && options.plan === undefined) return undefined;
  const scope = new Set<string>();
  for (const entry of options.changedFiles ?? []) {
    const path = typeof entry === "string" ? entry : entry.path;
    if (path) scope.add(normalizePath(path));
  }
  const pathToken = /[A-Za-z0-9_.@-]+(?:\/[A-Za-z0-9_.@-]+)+|[A-Za-z0-9_@-]+\.[A-Za-z0-9]{1,8}/g;
  const addFromText = (text: string | undefined): void => {
    if (!text) return;
    for (const match of text.matchAll(pathToken)) scope.add(normalizePath(match[0]));
  };
  for (const step of options.plan ?? []) {
    if (typeof step === "string") {
      addFromText(step);
    } else {
      addFromText(step.description);
      addFromText(step.title);
      for (const file of step.files ?? []) scope.add(normalizePath(file));
    }
  }
  return scope;
}

function isForbidden(filePath: string, forbiddenPaths: string[]): string | undefined {
  const segments = filePath.split("/");
  for (const raw of forbiddenPaths) {
    const pattern = normalizePath(raw).replace(/\/+$/, "");
    if (!pattern) continue;
    if (pattern.includes("/")) {
      if (filePath === pattern || filePath.startsWith(`${pattern}/`)) return raw;
    } else if (segments.includes(pattern)) {
      return raw;
    }
  }
  return undefined;
}

function formatSummary(files: ChangedFileDiff[]): string {
  let insertions = 0;
  let deletions = 0;
  for (const file of files) {
    insertions += file.insertions;
    deletions += file.deletions;
  }
  const n = files.length;
  return `${n} file${n === 1 ? "" : "s"} changed, ` +
    `${insertions} insertion${insertions === 1 ? "" : "s"}(+), ` +
    `${deletions} deletion${deletions === 1 ? "" : "s"}(-)`;
}

/** Inspects tracked changes (unstaged + staged) in a git workspace. */
export async function inspectDiff(workspace: string, options: DiffInspectorOptions = {}): Promise<DiffAnalysis> {
  const [unstaged, staged] = await Promise.all([
    runGitDiff(workspace, []),
    runGitDiff(workspace, ["--cached"])
  ]);

  const merged = new Map<string, ParsedFile>();
  for (const parsed of [...parseUnifiedDiff(unstaged), ...parseUnifiedDiff(staged)]) {
    const existing = merged.get(parsed.path);
    if (existing) {
      existing.insertions += parsed.insertions;
      existing.deletions += parsed.deletions;
      existing.hunks.push(...parsed.hunks);
    } else {
      merged.set(parsed.path, { ...parsed, hunks: [...parsed.hunks] });
    }
  }

  const scope = collectScope(options);
  const forbiddenPaths = options.forbiddenPaths ?? DEFAULT_FORBIDDEN_PATHS;
  const threshold = options.largeChangeThreshold ?? DEFAULT_LARGE_CHANGE_THRESHOLD;
  const suspicious: SuspiciousChange[] = [];

  const changedFiles: ChangedFileDiff[] = [...merged.values()]
    .sort((a, b) => a.path.localeCompare(b.path))
    .map(file => {
      const inScope = scope === undefined ? true : scope.has(file.path);
      const forbidden = isForbidden(file.path, forbiddenPaths);
      if (forbidden) {
        suspicious.push({
          path: file.path,
          reason: `forbidden path matched "${forbidden}"`,
          severity: "high"
        });
      }
      const changedLines = file.insertions + file.deletions;
      if (changedLines >= threshold) {
        suspicious.push({
          path: file.path,
          reason: `large change: ${changedLines} changed lines (threshold ${threshold})`,
          severity: "medium"
        });
      }
      return {
        path: file.path,
        insertions: file.insertions,
        deletions: file.deletions,
        hunks: file.hunks,
        inScope
      };
    });

  return {
    changedFiles,
    outOfScope: changedFiles.filter(f => !f.inScope).map(f => f.path),
    suspicious,
    summary: formatSummary(changedFiles)
  };
}

/** Builds Evidence of type "diff" for a completed diff analysis. */
export function diffEvidence(analysis: DiffAnalysis, at = Date.now()): Evidence {
  const ref = analysis.changedFiles.map(f => f.path).join(",") || "git-diff";
  const notes: string[] = [analysis.summary];
  if (analysis.outOfScope.length) notes.push(`outOfScope: ${analysis.outOfScope.join(", ")}`);
  if (analysis.suspicious.length) {
    notes.push(`suspicious: ${analysis.suspicious.map(s => `${s.path} (${s.reason})`).join("; ")}`);
  }
  return createEvidence({ type: "diff", ref, summary: notes.join(" | "), at });
}

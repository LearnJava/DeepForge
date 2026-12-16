import crypto from "node:crypto";
import path from "node:path";
import type { WorkspaceFile, WorkspaceInfo } from "./scanner.js";

export const DEFAULT_REPO_MAP_MAX_TOKENS = 2000;

export interface RepoMap {
  text: string;
  estimatedTokens: number;
  hash: string;
  cached: boolean;
}

export interface RepoMapCacheEntry {
  hash: string;
  text: string;
  estimatedTokens: number;
}

export type RepoMapCache = Map<string, RepoMapCacheEntry>;

export interface RepoMapOptions {
  maxTokens?: number;
  cache?: RepoMapCache;
}

const ENTRY_BASENAME = /^(index|main|cli|app|server)\.(ts|tsx|js|jsx|mjs|cjs|mts|cts|py|rs|go|java|kt)$/i;

function isEntryPoint(file: WorkspaceFile): boolean {
  const base = file.path.slice(file.path.lastIndexOf("/") + 1);
  if (ENTRY_BASENAME.test(base)) return true;
  if (/^cmd\/[^/]+\/main\.go$/.test(file.path)) return true;
  if (/^src\/(main|lib)\.rs$/.test(file.path)) return true;
  return false;
}

/** Content hash of the scanner input; invalidates the cached map on any file change. */
export function workspaceInputHash(info: WorkspaceInfo): string {
  const hash = crypto.createHash("sha256");
  hash.update(info.root);
  hash.update("\0");
  hash.update(info.truncated ? "1" : "0");
  for (const file of info.files) {
    hash.update(file.path);
    hash.update("\0");
    hash.update(file.hash);
    hash.update("\0");
  }
  for (const manifest of info.manifests) {
    hash.update("M");
    hash.update(manifest);
    hash.update("\0");
  }
  return hash.digest("hex");
}

function countByDir(files: WorkspaceFile[], depth: number): Array<{ dir: string; count: number }> {
  const counts = new Map<string, number>();
  for (const file of files) {
    const segments = file.path.split("/");
    if (segments.length <= depth) continue;
    const dir = segments.slice(0, depth).join("/");
    counts.set(dir, (counts.get(dir) ?? 0) + 1);
  }
  return [...counts.entries()]
    .map(([dir, count]) => ({ dir, count }))
    .sort((a, b) => b.count - a.count || a.dir.localeCompare(b.dir));
}

function renderLines(info: WorkspaceInfo): string[] {
  const rootName = path.basename(info.root) || info.root;
  const lines: string[] = [`# Repository Map: ${rootName}`];

  const languages = Object.entries(info.languages)
    .sort((a, b) => b[1] - a[1] || a[0].localeCompare(b[0]))
    .slice(0, 10)
    .map(([lang, count]) => `${lang}:${count}`);
  lines.push(`Files: ${info.totalFiles}${info.truncated ? " (truncated)" : ""}`);
  if (languages.length) lines.push(`Languages: ${languages.join(", ")}`);

  if (info.manifests.length) {
    lines.push("", "## Manifests");
    for (const m of info.manifests.slice(0, 25)) lines.push(`- ${m}`);
    if (info.manifests.length > 25) lines.push(`- ...+${info.manifests.length - 25} more`);
  }

  const entries = info.files
    .filter(f => !f.isTest && isEntryPoint(f))
    .map(f => f.path)
    .sort((a, b) => a.split("/").length - b.split("/").length || a.localeCompare(b))
    .slice(0, 12);
  if (entries.length) {
    lines.push("", "## Entry points");
    for (const e of entries) lines.push(`- ${e}`);
  }

  const top = countByDir(info.files, 1);
  if (top.length) {
    lines.push("", "## Top-level tree");
    for (const { dir, count } of top.slice(0, 20)) lines.push(`- ${dir}/ (${count} files)`);
    if (top.length > 20) lines.push(`- ...+${top.length - 20} more`);
  }

  const keyDirs = countByDir(info.files, 2)
    .filter(d => d.dir.includes("/"))
    .slice(0, 15);
  if (keyDirs.length) {
    lines.push("", "## Key directories");
    for (const { dir, count } of keyDirs) lines.push(`- ${dir}/ (${count} files)`);
  }

  return lines;
}

function clampToBudget(lines: string[], maxChars: number): string {
  let kept = lines;
  let text = kept.join("\n");
  if (text.length <= maxChars) return text;
  const marker = "...[truncated]";
  // Drop trailing lines (lowest priority sections last) until the marker fits.
  while (kept.length > 1) {
    kept = kept.slice(0, -1);
    const candidate = kept.join("\n").replace(/\n+$/, "");
    if (candidate.length + 1 + marker.length <= maxChars) return `${candidate}\n${marker}`;
  }
  const only = kept[0] ?? "";
  return only.length + 1 + marker.length <= maxChars ? `${only}\n${marker}` : only.slice(0, maxChars);
}

export function buildRepoMap(info: WorkspaceInfo, options: RepoMapOptions = {}): RepoMap {
  const maxTokens = options.maxTokens ?? DEFAULT_REPO_MAP_MAX_TOKENS;
  const hash = workspaceInputHash(info);
  const key = `${info.root}|${maxTokens}`;
  const cached = options.cache?.get(key);
  if (cached && cached.hash === hash) {
    return { text: cached.text, estimatedTokens: cached.estimatedTokens, hash, cached: true };
  }
  const text = clampToBudget(renderLines(info), Math.max(1, maxTokens) * 4);
  const estimatedTokens = Math.ceil(text.length / 4);
  options.cache?.set(key, { hash, text, estimatedTokens });
  return { text, estimatedTokens, hash, cached: false };
}

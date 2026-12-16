import crypto from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";

export interface WorkspaceFile {
  path: string;
  language: string;
  size: number;
  hash: string;
  large: boolean;
  isTest: boolean;
}

export interface WorkspaceInfo {
  root: string;
  files: WorkspaceFile[];
  manifests: string[];
  languages: Record<string, number>;
  totalFiles: number;
  truncated: boolean;
}

export interface ScannerLimits {
  maxFiles: number;
  maxDepth: number;
  timeoutMs: number;
  largeFileBytes: number;
}

export const DEFAULT_SCANNER_LIMITS: ScannerLimits = {
  maxFiles: 20_000,
  maxDepth: 12,
  timeoutMs: 15_000,
  largeFileBytes: 524_288
};

/** Stat cache for incremental scans: unchanged files reuse their content hash. */
export interface ScanCacheEntry {
  size: number;
  mtimeMs: number;
  hash: string;
}

export type ScanCache = Map<string, ScanCacheEntry>;

export interface ScanOptions {
  limits?: Partial<ScannerLimits>;
  cache?: ScanCache;
  /** Injectable clock, used by tests to exercise timeouts deterministically. */
  now?: () => number;
}

const SKIP_DIRS = new Set([".git", "node_modules", "target", "dist", "build"]);
const MANIFEST_NAMES = new Set([
  "Cargo.toml", "Cargo.lock", "package.json", "pnpm-workspace.yaml", "tsconfig.json",
  "pyproject.toml", "requirements.txt", "go.mod", "pom.xml", "build.gradle",
  "build.gradle.kts", "composer.json", "Gemfile", "Makefile", "CMakeLists.txt", "mix.exs"
]);

const LANGUAGE_BY_EXT: Record<string, string> = {
  ts: "typescript", tsx: "typescript", mts: "typescript", cts: "typescript",
  js: "javascript", jsx: "javascript", mjs: "javascript", cjs: "javascript",
  rs: "rust", py: "python", go: "go", java: "java", kt: "kotlin", kts: "kotlin",
  c: "c", h: "c", cc: "cpp", cpp: "cpp", cxx: "cpp", hpp: "cpp", cs: "csharp",
  rb: "ruby", php: "php", sh: "shell", bash: "shell", zsh: "shell", ps1: "powershell",
  json: "json", toml: "toml", yaml: "yaml", yml: "yaml", md: "markdown",
  html: "html", htm: "html", css: "css", scss: "css", sql: "sql", xml: "xml",
  swift: "swift", lua: "lua", vue: "vue", svelte: "svelte", txt: "text"
};

const LANGUAGE_BY_NAME: Record<string, string> = {
  Makefile: "make", "CMakeLists.txt": "cmake", Dockerfile: "dockerfile", Gemfile: "ruby"
};

interface IgnoreRule {
  base: string;
  pattern: string;
  negated: boolean;
  dirOnly: boolean;
  anchored: boolean;
  hasSlash: boolean;
  regex: RegExp;
}

function globToRegexSource(glob: string): string {
  let out = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          out += "(?:.*/)?";
        } else {
          out += ".*";
        }
      } else {
        out += "[^/]*";
      }
    } else if (ch === "?") {
      out += "[^/]";
    } else if (ch === "[") {
      const end = glob.indexOf("]", i + 1);
      if (end === -1) {
        out += "\\[";
      } else {
        out += glob.slice(i, end + 1);
        i = end;
      }
    } else {
      out += ch.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    }
  }
  return out;
}

function parseIgnoreFile(content: string, base: string): IgnoreRule[] {
  const rules: IgnoreRule[] = [];
  for (const rawLine of content.split(/\r?\n/)) {
    let line = rawLine.trim();
    if (!line || line.startsWith("#")) continue;
    let negated = false;
    if (line.startsWith("!")) {
      negated = true;
      line = line.slice(1);
    }
    const dirOnly = line.endsWith("/");
    if (dirOnly) line = line.slice(0, -1);
    const anchored = line.startsWith("/");
    if (anchored) line = line.slice(1);
    if (!line) continue;
    const hasSlash = line.includes("/");
    const regex = new RegExp(`^${globToRegexSource(line)}$`);
    rules.push({ base, pattern: line, negated, dirOnly, anchored, hasSlash, regex });
  }
  return rules;
}

function ruleMatches(rule: IgnoreRule, relPath: string, isDir: boolean): boolean {
  let rel = relPath;
  if (rule.base) {
    if (!rel.startsWith(`${rule.base}/`)) return false;
    rel = rel.slice(rule.base.length + 1);
  }
  const candidate = rule.hasSlash || rule.anchored ? rel : rel.slice(rel.lastIndexOf("/") + 1);
  if (rule.dirOnly && !isDir) return false;
  return rule.regex.test(candidate);
}

function isIgnored(rules: IgnoreRule[], relPath: string, isDir: boolean): boolean {
  const segments = relPath.split("/");
  const candidates: Array<{ path: string; dir: boolean }> = [];
  let prefix = "";
  for (let i = 0; i < segments.length; i++) {
    prefix = i === 0 ? segments[0]! : `${prefix}/${segments[i]!}`;
    const isLast = i === segments.length - 1;
    candidates.push({ path: prefix, dir: isLast ? isDir : true });
  }
  let ignored = false;
  for (const rule of rules) {
    if (candidates.some(c => ruleMatches(rule, c.path, c.dir))) ignored = !rule.negated;
  }
  return ignored;
}

function languageFor(relPath: string): string {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  const byName = LANGUAGE_BY_NAME[base];
  if (byName) return byName;
  const ext = base.includes(".") ? base.slice(base.lastIndexOf(".") + 1).toLowerCase() : "";
  return LANGUAGE_BY_EXT[ext] ?? "unknown";
}

function isManifest(relPath: string): boolean {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  return MANIFEST_NAMES.has(base) || base.endsWith(".csproj") || base.endsWith(".sln");
}

function isTestPath(relPath: string): boolean {
  const base = relPath.slice(relPath.lastIndexOf("/") + 1);
  if (/\.(test|spec)\.[^/]+$/i.test(base)) return true;
  if (/^test_.+\.py$/i.test(base) || /_test\.(py|go|rb)$/i.test(base)) return true;
  if (/\.(tests?|specs?)\.[^/]+$/i.test(base)) return true;
  return /(^|\/)(tests?|__tests__|specs?)\//i.test(relPath);
}

function isBinary(buffer: Uint8Array): boolean {
  const limit = Math.min(buffer.length, 8192);
  for (let i = 0; i < limit; i++) {
    if (buffer[i] === 0) return true;
  }
  return false;
}

function hashContent(buffer: Buffer): string {
  return crypto.createHash("sha256").update(buffer).digest("hex");
}

/** Parses `[workspace] members = [...]` from a Cargo.toml content. */
function parseCargoWorkspaceMembers(content: string): string[] | null {
  const section = content.match(/\[workspace\]([\s\S]*?)(?:\n\[|$)/);
  if (!section) return null;
  const members = section[1]!.match(/members\s*=\s*\[([\s\S]*?)\]/);
  if (!members) return [];
  const out: string[] = [];
  for (const m of members[1]!.matchAll(/"([^"]+)"/g)) out.push(m[1]!);
  return out;
}

async function expandWorkspaceManifest(root: string, memberPattern: string): Promise<string[]> {
  const clean = memberPattern.replace(/\\/g, "/").replace(/\/+$/, "");
  const parts = clean.split("/");
  let dirs = [""];
  for (const part of parts) {
    const next: string[] = [];
    for (const dir of dirs) {
      if (part.includes("*")) {
        try {
          const entries = await fs.readdir(path.join(root, dir), { withFileTypes: true });
          const re = new RegExp(`^${globToRegexSource(part)}$`);
          for (const entry of entries) {
            if (entry.isDirectory() && re.test(entry.name)) next.push(dir ? `${dir}/${entry.name}` : entry.name);
          }
        } catch { /* unreadable member dir is skipped */ }
      } else {
        next.push(dir ? `${dir}/${part}` : part);
      }
    }
    dirs = next;
  }
  const manifests: string[] = [];
  for (const dir of dirs) {
    const rel = dir ? `${dir}/Cargo.toml` : "Cargo.toml";
    try {
      const stat = await fs.stat(path.join(root, rel));
      if (stat.isFile()) manifests.push(rel);
    } catch { /* missing member manifest is skipped */ }
  }
  return manifests;
}

export async function scanWorkspace(root: string, options: ScanOptions = {}): Promise<WorkspaceInfo> {
  const limits: ScannerLimits = { ...DEFAULT_SCANNER_LIMITS, ...options.limits };
  const now = options.now ?? Date.now;
  const cache = options.cache;
  const started = now();
  const absRoot = path.resolve(root);
  const files: WorkspaceFile[] = [];
  const manifestSet = new Set<string>();
  const workspaceMembers: string[] = [];
  let truncated = false;
  let stopped = false;

  const checkLimits = (): boolean => {
    if (stopped) return true;
    if (files.length >= limits.maxFiles || now() - started >= limits.timeoutMs) {
      truncated = true;
      stopped = true;
    }
    return stopped;
  };

  const rootRules: IgnoreRule[] = [];
  for (const name of [".gitignore", ".deepforgeignore"]) {
    try {
      rootRules.push(...parseIgnoreFile(await fs.readFile(path.join(absRoot, name), "utf8"), ""));
    } catch { /* missing ignore file */ }
  }

  async function walk(absDir: string, relDir: string, depth: number, inherited: IgnoreRule[]): Promise<void> {
    if (checkLimits()) return;
    let rules = inherited;
    if (relDir !== "") {
      try {
        const local = await fs.readFile(path.join(absDir, ".gitignore"), "utf8");
        rules = [...inherited, ...parseIgnoreFile(local, relDir)];
      } catch { /* no nested .gitignore */ }
    }
    let entries;
    try {
      entries = await fs.readdir(absDir, { withFileTypes: true });
    } catch {
      return;
    }
    entries.sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0));

    for (const entry of entries) {
      if (checkLimits()) return;
      if (entry.isSymbolicLink()) continue;
      const rel = relDir ? `${relDir}/${entry.name}` : entry.name;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        if (isIgnored(rules, rel, true)) continue;
        if (depth + 1 > limits.maxDepth) {
          truncated = true;
          continue;
        }
        await walk(path.join(absDir, entry.name), rel, depth + 1, rules);
        if (stopped) return;
        continue;
      }
      if (!entry.isFile()) continue;
      if (isIgnored(rules, rel, false)) continue;

      const absFile = path.join(absDir, entry.name);
      let stat;
      try {
        stat = await fs.stat(absFile);
      } catch {
        continue;
      }
      if (stat.size > limits.largeFileBytes) {
        // Large files are still indexed, but flagged so callers can skip reading them.
      }
      const cached = cache?.get(absFile);
      let hash: string;
      if (cached && cached.size === stat.size && cached.mtimeMs === stat.mtimeMs) {
        hash = cached.hash;
        if (entry.name === "Cargo.toml") {
          try {
            const members = parseCargoWorkspaceMembers(await fs.readFile(absFile, "utf8"));
            if (members !== null) for (const pattern of members) workspaceMembers.push(pattern);
          } catch { /* unreadable manifest */ }
        }
      } else {
        let buffer: Buffer;
        try {
          buffer = await fs.readFile(absFile);
        } catch {
          continue;
        }
        if (isBinary(buffer)) continue;
        hash = hashContent(buffer);
        cache?.set(absFile, { size: stat.size, mtimeMs: stat.mtimeMs, hash });
        if (entry.name === "Cargo.toml") {
          const members = parseCargoWorkspaceMembers(buffer.toString("utf8"));
          if (members !== null) {
            for (const pattern of members) workspaceMembers.push(pattern);
          }
        }
      }
      const language = languageFor(rel);
      files.push({
        path: rel,
        language,
        size: stat.size,
        hash,
        large: stat.size > limits.largeFileBytes,
        isTest: isTestPath(rel)
      });
      if (isManifest(rel)) manifestSet.add(rel);
    }
  }

  await walk(absRoot, "", 0, rootRules);

  for (const pattern of workspaceMembers) {
    for (const rel of await expandWorkspaceManifest(absRoot, pattern)) manifestSet.add(rel);
  }

  const languages: Record<string, number> = {};
  for (const file of files) {
    languages[file.language] = (languages[file.language] ?? 0) + 1;
  }

  return {
    root: absRoot,
    files,
    manifests: [...manifestSet].sort(),
    languages,
    totalFiles: files.length,
    truncated
  };
}

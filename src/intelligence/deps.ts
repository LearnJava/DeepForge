import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace, type WorkspaceInfo } from "../context/scanner.js";
import { buildRepoMap, type RepoMap } from "../context/repo-map.js";

export interface DependencyGraphSnapshot {
  root: string;
  files: string[];
  dependencies: Record<string, string[]>;
  repoMap: RepoMap;
}

export interface ImpactReport {
  changedFiles: string[];
  directDependents: string[];
  transitiveDependents: string[];
  affectedFiles: string[];
  repoMap: RepoMap;
}

export interface DependencyGraph {
  build(input: string | WorkspaceInfo): Promise<DependencyGraphSnapshot>;
  getDependencies(file: string): string[];
  getDependents(file: string): string[];
  getTransitiveDependents(files: string | string[]): string[];
  impact(files: string | string[]): ImpactReport;
}

const TS_EXTENSIONS = [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"];
const posix = path.posix;

function normalizeFile(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function stripComments(content: string): string {
  return content
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/^\s*\/\/.*$/gm, "")
    .replace(/\/\/.*$/gm, "");
}

function parseTsImportSpecs(content: string): string[] {
  const clean = stripComments(content);
  const specs: string[] = [];
  for (const re of [
    /\b(?:import|export)\s+(?:type\s+)?[^;"']*?\bfrom\s*["']([^"']+)["']/g,
    /\bimport\s*["']([^"']+)["']/g,
    /\bimport\s*\(\s*["']([^"']+)["']\s*\)/g
  ]) {
    for (const m of clean.matchAll(re)) specs.push(m[1]!);
  }
  return specs;
}

function resolveTsImport(from: string, spec: string, fileSet: Set<string>): string | null {
  if (!spec.startsWith(".")) return null;
  const base = posix.normalize(posix.join(posix.dirname(from), spec));
  if (fileSet.has(base)) return base;
  const candidates: string[] = [];
  const jsExt = base.match(/^(.*)\.(m|c)?js$/);
  if (jsExt) {
    for (const ext of [".ts", ".tsx", ".mts", ".cts", ".js", ".jsx", ".mjs", ".cjs"]) {
      candidates.push(`${jsExt[1]}${ext}`);
    }
  }
  if (!/\.[A-Za-z0-9]+$/.test(posix.basename(base))) {
    for (const ext of TS_EXTENSIONS) candidates.push(`${base}${ext}`);
  }
  for (const ext of TS_EXTENSIONS) candidates.push(posix.join(base, `index${ext}`));
  return candidates.find(c => fileSet.has(c)) ?? null;
}

function splitTopLevel(text: string, separator: string): string[] {
  const parts: string[] = [];
  let depth = 0;
  let start = 0;
  for (let i = 0; i < text.length; i++) {
    const ch = text[i]!;
    if (ch === "{") depth++;
    else if (ch === "}") depth--;
    else if (ch === separator && depth === 0) {
      parts.push(text.slice(start, i));
      start = i + 1;
    }
  }
  parts.push(text.slice(start));
  return parts;
}

function expandUseSpec(spec: string): string[] {
  let clean = spec.trim();
  if (!clean) return [];
  clean = clean.replace(/^::/, "").split(/\s+as\s+/)[0]!.trim();
  const open = clean.indexOf("{");
  if (open !== -1) {
    const close = clean.lastIndexOf("}");
    if (close > open) {
      const prefix = clean.slice(0, open).replace(/::$/, "");
      const inner = clean.slice(open + 1, close);
      return splitTopLevel(inner, ",").flatMap(part => {
        const joined = prefix && part.trim() ? `${prefix}::${part.trim()}` : part.trim();
        return expandUseSpec(joined);
      });
    }
  }
  if (clean.endsWith("*")) return [];
  const segments = clean.split("::").map(s => s.trim()).filter(Boolean);
  if (!segments.length) return [];
  if (segments[segments.length - 1] === "self") segments.pop();
  if (!segments.length) return [];
  return [segments.join("::")];
}

function parseRustUseSpecs(content: string): string[] {
  const clean = stripComments(content);
  const out: string[] = [];
  for (const m of clean.matchAll(/\buse\s+([^;]+);/g)) {
    out.push(...expandUseSpec(m[1]!));
  }
  return out;
}

function parseRustMods(content: string): string[] {
  const clean = stripComments(content);
  const out: string[] = [];
  for (const m of clean.matchAll(/^\s*(?:pub(?:\([^)]*\))?\s+)?mod\s+([A-Za-z_][A-Za-z0-9_]*)\s*;/gm)) {
    out.push(m[1]!);
  }
  return out;
}

function moduleDir(file: string): string {
  const base = posix.basename(file);
  const dir = posix.dirname(file);
  if (base === "mod.rs" || base === "lib.rs" || base === "main.rs") return dir === "." ? "" : dir;
  const stem = base.replace(/\.rs$/, "");
  return dir === "." ? stem : `${dir}/${stem}`;
}

function crateRoot(file: string, fileSet: Set<string>): string {
  let dir = posix.dirname(file);
  while (dir && dir !== ".") {
    if (fileSet.has(`${dir}/lib.rs`) || fileSet.has(`${dir}/main.rs`)) return dir;
    const parent = posix.dirname(dir);
    if (parent === dir) break;
    dir = parent;
  }
  const root = posix.dirname(file);
  return root === "." ? "" : root;
}

function resolveRustModule(baseDir: string, segments: string[], fileSet: Set<string>): string | null {
  const join = (segs: string[]) => (baseDir ? `${baseDir}/${segs.join("/")}` : segs.join("/"));
  for (let len = segments.length; len >= 1; len--) {
    const prefix = join(segments.slice(0, len));
    for (const candidate of [`${prefix}.rs`, `${prefix}/mod.rs`]) {
      if (fileSet.has(candidate)) return candidate;
    }
  }
  return null;
}

function resolveRustUse(from: string, spec: string, fileSet: Set<string>): string | null {
  const segments = spec.split("::").filter(Boolean);
  if (!segments.length) return null;
  const head = segments[0]!;
  if (head === "crate") {
    return resolveRustModule(crateRoot(from, fileSet), segments.slice(1), fileSet);
  }
  if (head === "self") {
    return resolveRustModule(moduleDir(from), segments.slice(1), fileSet);
  }
  if (head === "super") {
    let dir = moduleDir(from);
    let rest = segments.slice(1);
    const ascend = () => {
      dir = posix.dirname(dir);
      if (dir === ".") dir = "";
    };
    ascend();
    while (rest[0] === "super") {
      ascend();
      rest = rest.slice(1);
    }
    return resolveRustModule(dir, rest, fileSet);
  }
  return null;
}

function resolveRustMod(from: string, modName: string, fileSet: Set<string>): string | null {
  return resolveRustModule(moduleDir(from), [modName], fileSet);
}

function isRustFile(file: string): boolean {
  return file.endsWith(".rs");
}

function isTsFile(file: string): boolean {
  return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/.test(file);
}

async function parseEdges(info: WorkspaceInfo): Promise<Map<string, string[]>> {
  const edges = new Map<string, string[]>();
  const analyzed = info.files.filter(f => isRustFile(f.path) || isTsFile(f.path));
  const fileSet = new Set(analyzed.map(f => f.path));

  for (const file of analyzed) {
    let content: string;
    try {
      content = await fs.readFile(path.join(info.root, file.path), "utf8");
    } catch {
      edges.set(file.path, []);
      continue;
    }
    const resolved = new Set<string>();
    if (isRustFile(file.path)) {
      for (const modName of parseRustMods(content)) {
        const target = resolveRustMod(file.path, modName, fileSet);
        if (target && target !== file.path) resolved.add(target);
      }
      for (const spec of parseRustUseSpecs(content)) {
        const target = resolveRustUse(file.path, spec, fileSet);
        if (target && target !== file.path) resolved.add(target);
      }
    } else {
      for (const spec of parseTsImportSpecs(content)) {
        const target = resolveTsImport(file.path, spec, fileSet);
        if (target && target !== file.path) resolved.add(target);
      }
    }
    edges.set(file.path, [...resolved].sort((a, b) => a.localeCompare(b)));
  }
  return edges;
}

export function createDependencyGraph(): DependencyGraph {
  let dependencies = new Map<string, string[]>();
  let dependents = new Map<string, string[]>();
  let snapshot: DependencyGraphSnapshot | null = null;

  const directDependents = (file: string): string[] => dependents.get(normalizeFile(file)) ?? [];

  const reverseClosure = (changed: string[]): string[] => {
    const visited = new Set<string>();
    const queue = [...changed];
    while (queue.length) {
      const current = queue.shift()!;
      for (const dependent of directDependents(current)) {
        if (changed.includes(dependent) || visited.has(dependent)) continue;
        visited.add(dependent);
        queue.push(dependent);
      }
    }
    return [...visited].sort((a, b) => a.localeCompare(b));
  };

  return {
    async build(input: string | WorkspaceInfo): Promise<DependencyGraphSnapshot> {
      const info = typeof input === "string" ? await scanWorkspace(input) : input;
      dependencies = await parseEdges(info);
      dependents = new Map();
      for (const [file, deps] of dependencies) {
        for (const dep of deps) {
          const list = dependents.get(dep) ?? [];
          list.push(file);
          dependents.set(dep, list);
        }
      }
      for (const [file, list] of dependents) {
        dependents.set(file, [...new Set(list)].sort((a, b) => a.localeCompare(b)));
      }
      const sortedDependencies: Record<string, string[]> = {};
      for (const [file, deps] of [...dependencies.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
        sortedDependencies[file] = [...deps];
      }
      snapshot = {
        root: info.root,
        files: info.files.map(f => f.path).sort((a, b) => a.localeCompare(b)),
        dependencies: sortedDependencies,
        repoMap: buildRepoMap(info)
      };
      return {
        ...snapshot,
        files: [...snapshot.files],
        dependencies: Object.fromEntries(Object.entries(sortedDependencies).map(([k, v]) => [k, [...v]]))
      };
    },

    getDependencies(file: string): string[] {
      return [...(dependencies.get(normalizeFile(file)) ?? [])];
    },

    getDependents(file: string): string[] {
      return [...directDependents(file)];
    },

    getTransitiveDependents(files: string | string[]): string[] {
      const changed = (Array.isArray(files) ? files : [files]).map(normalizeFile);
      return reverseClosure(changed);
    },

    impact(files: string | string[]): ImpactReport {
      const changedFiles = [...new Set((Array.isArray(files) ? files : [files]).map(normalizeFile))].sort(
        (a, b) => a.localeCompare(b)
      );
      const direct = new Set<string>();
      for (const file of changedFiles) {
        for (const dependent of directDependents(file)) {
          if (!changedFiles.includes(dependent)) direct.add(dependent);
        }
      }
      const transitive = reverseClosure(changedFiles);
      const affected = [...new Set([...changedFiles, ...transitive])].sort((a, b) => a.localeCompare(b));
      return {
        changedFiles,
        directDependents: [...direct].sort((a, b) => a.localeCompare(b)),
        transitiveDependents: transitive,
        affectedFiles: affected,
        repoMap: snapshot?.repoMap ?? buildRepoMap({ root: "", files: [], manifests: [], languages: {}, totalFiles: 0, truncated: false })
      };
    }
  };
}

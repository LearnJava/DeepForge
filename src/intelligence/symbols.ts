import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace, type WorkspaceInfo } from "../context/scanner.js";

export type SymbolKind =
  | "struct"
  | "trait"
  | "impl"
  | "fn"
  | "mod"
  | "enum"
  | "function"
  | "class"
  | "interface"
  | "type"
  | "variable";

export interface SymbolEntry {
  name: string;
  kind: SymbolKind;
  file: string;
  line: number;
  exported: boolean;
  dependencies: string[];
  usedBy: string[];
}

export interface SymbolIndex {
  build(input: string | WorkspaceInfo): Promise<SymbolEntry[]>;
  find(name: string): SymbolEntry[];
  list(): SymbolEntry[];
  getDependencies(name: string): SymbolEntry[];
  getDependents(name: string): SymbolEntry[];
}

const RUST_KIND = /^\s*(?:pub(?:\([^)]*\))?\s+)?(struct|trait|enum|mod)\s+([A-Za-z_][A-Za-z0-9_]*)/;
const RUST_FN = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:default\s+)?(?:const\s+)?(?:async\s+)?(?:unsafe\s+)?(?:extern\s+(?:"[^"]*"\s+)?)?fn\s+([A-Za-z_][A-Za-z0-9_]*)/;
const RUST_IMPL = /^\s*(?:pub(?:\([^)]*\))?\s+)?(?:unsafe\s+)?impl(?:<[^>]*>)?\s+(?:<[^>]*>\s*)?([^{]+)/;
const RUST_PUB = /^\s*pub(?:\([^)]*\))?\s+/;

const TS_EXPORT = /^\s*export\s+(?:default\s+)?/;

interface RawSymbol {
  name: string;
  kind: SymbolKind;
  line: number;
  exported: boolean;
}

function isCommentLine(line: string): boolean {
  const t = line.trim();
  return t.startsWith("//") || t.startsWith("/*") || t.startsWith("*") || t.startsWith("#!");
}

function parseRustLine(line: string): RawSymbol | null {
  if (isCommentLine(line)) return null;
  const kind = line.match(RUST_KIND);
  if (kind) {
    return {
      name: kind[2]!,
      kind: kind[1] as SymbolKind,
      line: 0,
      exported: RUST_PUB.test(line)
    };
  }
  const fn = line.match(RUST_FN);
  if (fn) {
    return {
      name: fn[1]!,
      kind: "fn",
      line: 0,
      exported: RUST_PUB.test(line)
    };
  }
  const impl = line.match(RUST_IMPL);
  if (impl) {
    const target = impl[1]!.split(/\bwhere\b/)[0]!;
    const forPart = target.includes(" for ") ? target.slice(target.lastIndexOf(" for ") + 5) : target;
    const clean = forPart.replace(/<[^>]*>/g, "").trim();
    const nameMatch = clean.match(/[A-Za-z_][A-Za-z0-9_]*/);
    if (nameMatch) {
      return { name: nameMatch[0], kind: "impl", line: 0, exported: RUST_PUB.test(line) };
    }
  }
  return null;
}

function parseTsLine(line: string): RawSymbol | null {
  if (isCommentLine(line)) return null;
  const exported = TS_EXPORT.test(line);
  const body = line.replace(TS_EXPORT, "").trimStart();

  const fn = body.match(/^(?:declare\s+)?(?:async\s+)?function\s*\*?\s*([A-Za-z_$][A-Za-z0-9_$]*)/);
  if (fn) return { name: fn[1]!, kind: "function", line: 0, exported };

  const cls = body.match(/^(?:declare\s+)?(?:abstract\s+)?class\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
  if (cls) return { name: cls[1]!, kind: "class", line: 0, exported };

  const iface = body.match(/^(?:declare\s+)?interface\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
  if (iface) return { name: iface[1]!, kind: "interface", line: 0, exported };

  const enumDecl = body.match(/^(?:declare\s+)?(?:const\s+)?enum\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
  if (enumDecl) return { name: enumDecl[1]!, kind: "enum", line: 0, exported };

  const typeDecl = body.match(/^(?:declare\s+)?type\s+([A-Za-z_$][A-Za-z0-9_$]*)\s*(?:<|=)/);
  if (typeDecl) return { name: typeDecl[1]!, kind: "type", line: 0, exported };

  const variable = body.match(/^(?:declare\s+)?(?:const|let|var)\s+([A-Za-z_$][A-Za-z0-9_$]*)/);
  if (variable) return { name: variable[1]!, kind: "variable", line: 0, exported };

  return null;
}

function parseFileSymbols(file: string, content: string): RawSymbol[] {
  const base = file.slice(file.lastIndexOf("/") + 1);
  const isRust = base.endsWith(".rs");
  const isTs = /\.(ts|tsx|mts|cts)$/.test(base);
  if (!isRust && !isTs) return [];
  const out: RawSymbol[] = [];
  const lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const parsed = isRust ? parseRustLine(lines[i]!) : parseTsLine(lines[i]!);
    if (parsed) out.push({ ...parsed, line: i + 1 });
  }
  return out;
}

function parseTsImports(content: string): string[] {
  const names = new Set<string>();
  for (const m of content.matchAll(/\bimport\s+(?:type\s+)?([\s\S]*?)\s+from\s*["'][^"']+["']/g)) {
    const clause = m[1]!;
    const braces = clause.match(/\{([\s\S]*?)\}/);
    if (braces) {
      for (const part of braces[1]!.split(",")) {
        const clean = part.trim().replace(/^type\s+/, "");
        if (!clean) continue;
        const alias = clean.split(/\s+as\s+/);
        for (const piece of alias) {
          const ident = piece.trim().match(/^[A-Za-z_$][A-Za-z0-9_$]*$/);
          if (ident) names.add(ident[0]);
        }
      }
    }
    const outside = clause.replace(/\{[\s\S]*?\}/, "").replace(/\*\s+as\s+/g, "").trim();
    const def = outside.split(",")[0]?.trim();
    if (def && /^[A-Za-z_$][A-Za-z0-9_$]*$/.test(def)) names.add(def);
  }
  for (const m of content.matchAll(/\bimport\s+\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)/g)) {
    names.add(m[1]!);
  }
  return [...names];
}

function parseUseSpec(spec: string, out: Set<string>): void {
  const clean = spec.replace(/\s+/g, " ").trim();
  if (!clean) return;
  const braces = clean.match(/^(.*?)\{([\s\S]*)\}$/);
  if (braces) {
    const prefix = braces[1]!.replace(/::$/, "");
    for (const part of braces[2]!.split(",")) {
      parseUseSpec(`${prefix}::${part.trim()}`, out);
    }
    return;
  }
  const withoutAlias = clean.split(/\s+as\s+/)[0]!.trim();
  if (!withoutAlias || withoutAlias.endsWith("*")) return;
  const segments = withoutAlias.split("::").map(s => s.trim()).filter(Boolean);
  if (!segments.length) return;
  let last = segments[segments.length - 1]!;
  if (last === "self" && segments.length > 1) last = segments[segments.length - 2]!;
  if (last === "self" || last === "super" || last === "crate") return;
  if (/^[A-Za-z_][A-Za-z0-9_]*$/.test(last)) out.add(last);
}

function parseRustImports(content: string): string[] {
  const names = new Set<string>();
  for (const m of content.matchAll(/\buse\s+([^;]+);/g)) {
    parseUseSpec(m[1]!, names);
  }
  return [...names];
}

function identifierPattern(name: string): RegExp {
  const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![A-Za-z0-9_$])${escaped}(?![A-Za-z0-9_$])`);
}

function isRustOrTsFile(file: string): boolean {
  const base = file.slice(file.lastIndexOf("/") + 1);
  return base.endsWith(".rs") || /\.(ts|tsx|mts|cts)$/.test(base);
}

async function parseWorkspace(info: WorkspaceInfo): Promise<SymbolEntry[]> {
  const entries: SymbolEntry[] = [];
  const files = info.files.filter(f => isRustOrTsFile(f.path));
  const contents = new Map<string, string>();
  const importsByFile = new Map<string, string[]>();
  const namesByFile = new Map<string, string[]>();

  for (const file of files) {
    let content: string;
    try {
      content = await fs.readFile(path.join(info.root, file.path), "utf8");
    } catch {
      continue;
    }
    contents.set(file.path, content);
    const raw = parseFileSymbols(file.path, content);
    if (!raw.length) continue;
    namesByFile.set(file.path, [...new Set(raw.map(s => s.name))]);
    const base = file.path.slice(file.path.lastIndexOf("/") + 1);
    importsByFile.set(file.path, base.endsWith(".rs") ? parseRustImports(content) : parseTsImports(content));
    for (const sym of raw) {
      entries.push({
        name: sym.name,
        kind: sym.kind,
        file: file.path,
        line: sym.line,
        exported: sym.exported,
        dependencies: [],
        usedBy: []
      });
    }
  }

  const indexedNames = new Set(entries.map(e => e.name));
  const byName = new Map<string, SymbolEntry[]>();
  for (const entry of entries) {
    const list = byName.get(entry.name) ?? [];
    list.push(entry);
    byName.set(entry.name, list);
  }

  for (const [file, fileEntries] of groupByFile(entries)) {
    const lines = (contents.get(file) ?? "").split(/\r?\n/);
    const candidates = [...new Set([...(importsByFile.get(file) ?? []), ...(namesByFile.get(file) ?? [])])]
      .filter(name => indexedNames.has(name));
    const ordered = [...fileEntries].sort((a, b) => a.line - b.line);
    for (let i = 0; i < ordered.length; i++) {
      const entry = ordered[i]!;
      const end = i + 1 < ordered.length ? ordered[i + 1]!.line - 1 : lines.length;
      const body = lines.slice(entry.line - 1, end).join("\n");
      entry.dependencies = candidates
        .filter(name => name !== entry.name && identifierPattern(name).test(body))
        .sort((a, b) => a.localeCompare(b));
    }
  }

  for (const entry of entries) {
    for (const dep of entry.dependencies) {
      for (const target of byName.get(dep) ?? []) {
        if (!target.usedBy.includes(entry.name)) target.usedBy.push(entry.name);
      }
    }
  }
  for (const entry of entries) entry.usedBy.sort((a, b) => a.localeCompare(b));

  return entries;
}

function groupByFile(entries: SymbolEntry[]): Map<string, SymbolEntry[]> {
  const map = new Map<string, SymbolEntry[]>();
  for (const entry of entries) {
    const list = map.get(entry.file) ?? [];
    list.push(entry);
    map.set(entry.file, list);
  }
  return map;
}

export function createSymbolIndex(): SymbolIndex {
  let entries: SymbolEntry[] = [];

  return {
    async build(input: string | WorkspaceInfo): Promise<SymbolEntry[]> {
      const info = typeof input === "string" ? await scanWorkspace(input) : input;
      entries = await parseWorkspace(info);
      return entries.map(e => ({ ...e, dependencies: [...e.dependencies], usedBy: [...e.usedBy] }));
    },

    find(name: string): SymbolEntry[] {
      return entries.filter(e => e.name === name).map(e => ({
        ...e,
        dependencies: [...e.dependencies],
        usedBy: [...e.usedBy]
      }));
    },

    list(): SymbolEntry[] {
      return entries.map(e => ({ ...e, dependencies: [...e.dependencies], usedBy: [...e.usedBy] }));
    },

    getDependencies(name: string): SymbolEntry[] {
      const deps = new Set<string>();
      for (const entry of entries) {
        if (entry.name === name) for (const dep of entry.dependencies) deps.add(dep);
      }
      return entries
        .filter(e => deps.has(e.name))
        .map(e => ({ ...e, dependencies: [...e.dependencies], usedBy: [...e.usedBy] }));
    },

    getDependents(name: string): SymbolEntry[] {
      const users = new Set<string>();
      for (const entry of entries) {
        if (entry.name === name) for (const user of entry.usedBy) users.add(user);
      }
      return entries
        .filter(e => users.has(e.name))
        .map(e => ({ ...e, dependencies: [...e.dependencies], usedBy: [...e.usedBy] }));
    }
  };
}

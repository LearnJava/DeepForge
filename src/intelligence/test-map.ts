import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace, type WorkspaceInfo } from "../context/scanner.js";
import { createDependencyGraph } from "./deps.js";

export interface TestSourceMapSnapshot {
  root: string;
  testFiles: string[];
  testToSource: Record<string, string[]>;
  sourceToTests: Record<string, string[]>;
  packages: Record<string, string>;
}

export interface TestToSourceMap {
  build(input: string | WorkspaceInfo): Promise<TestSourceMapSnapshot>;
  getSources(testFile: string): string[];
  getTests(sourceFile: string): string[];
  getCargoPackage(file: string): string | null;
  cargoTestCommand(file: string): string | null;
}

const SOURCE_EXT = /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs|rs|py|go)$/i;

function normalizeFile(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function baseName(file: string): string {
  return file.slice(file.lastIndexOf("/") + 1);
}

function dirOf(file: string): string {
  const idx = file.lastIndexOf("/");
  return idx === -1 ? "" : file.slice(0, idx);
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx <= 0 ? name : name.slice(0, idx);
}

function testStem(file: string): string {
  return stripExtension(baseName(file))
    .replace(/(\.|_)(test|spec)$/i, "")
    .replace(/^(test|spec)_/i, "")
    .toLowerCase();
}

function parseCargoPackageName(content: string): string | undefined {
  const section = content.match(/\[package\]([\s\S]*?)(?:\n\[|$)/);
  if (!section) return undefined;
  return section[1]!.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
}

async function readText(abs: string): Promise<string | undefined> {
  try {
    return await fs.readFile(abs, "utf8");
  } catch {
    return undefined;
  }
}

async function loadPackages(root: string, info: WorkspaceInfo): Promise<Map<string, string>> {
  const packages = new Map<string, string>();
  for (const manifest of info.manifests.filter(m => baseName(m) === "Cargo.toml").sort()) {
    const text = await readText(path.join(root, manifest));
    if (!text) continue;
    const name = parseCargoPackageName(text);
    if (name) packages.set(dirOf(manifest), name);
  }
  return packages;
}

function packageForFile(file: string, packages: Map<string, string>): string | null {
  let dir = dirOf(file);
  for (;;) {
    const name = packages.get(dir);
    if (name) return name;
    if (!dir) return null;
    dir = dirOf(dir);
  }
}

function parseLcovRelations(
  content: string,
  testByBase: Map<string, string>,
  fileSet: Set<string>
): Record<string, string[]> {
  const out: Record<string, string[]> = {};
  let testName = "";
  for (const raw of content.split(/\r?\n/)) {
    const line = raw.trim();
    if (line.startsWith("TN:")) {
      testName = line.slice(3).trim();
      continue;
    }
    if (!line.startsWith("SF:")) continue;
    const source = normalizeFile(line.slice(3).trim()).replace(/^\.\//, "");
    if (!fileSet.has(source)) continue;
    const resolvedTest = resolveTestName(testName, testByBase);
    if (!resolvedTest) continue;
    const list = out[resolvedTest] ?? [];
    if (!list.includes(source)) list.push(source);
    out[resolvedTest] = list;
  }
  return out;
}

function resolveTestName(name: string, testByBase: Map<string, string>): string | null {
  const clean = normalizeFile(name.trim());
  if (!clean) return null;
  const exact = testByBase.get(clean);
  if (exact) return exact;
  const base = baseName(clean);
  if (testByBase.has(base)) return testByBase.get(base)!;
  const stem = base.toLowerCase();
  for (const [key, file] of testByBase) {
    if (stripExtension(baseName(key)).toLowerCase() === stem || stripExtension(baseName(file)).toLowerCase() === stem) {
      return file;
    }
  }
  return null;
}

function isInlineRustTest(content: string): boolean {
  return /#\[(?:cfg\(\s*test\s*\)|test)\]/.test(content);
}

export function createTestToSourceMap(): TestToSourceMap {
  let testToSource = new Map<string, string[]>();
  let sourceToTests = new Map<string, string[]>();
  let packages = new Map<string, string>();
  let allPackages = new Map<string, string>();
  let root = "";

  const lookupPackage = (file: string): string | null => {
    const name = packageForFile(normalizeFile(file), packages);
    return name ?? allPackages.get("") ?? null;
  };

  return {
    async build(input: string | WorkspaceInfo): Promise<TestSourceMapSnapshot> {
      const info = typeof input === "string" ? await scanWorkspace(input) : input;
      root = info.root;
      packages = await loadPackages(root, info);
      allPackages = packages;

      const contents = new Map<string, string>();
      const sourceCandidates: string[] = [];
      const testFiles = new Set<string>();
      for (const file of info.files) {
        if (!SOURCE_EXT.test(file.path)) continue;
        const content = await readText(path.join(root, file.path));
        if (content === undefined) continue;
        contents.set(file.path, content);
        const inlineTest = file.path.endsWith(".rs") && isInlineRustTest(content);
        if (file.isTest || inlineTest) testFiles.add(file.path);
        else sourceCandidates.push(file.path);
      }

      const fileSet = new Set(info.files.map(f => f.path));
      const testByBase = new Map<string, string>();
      for (const testFile of testFiles) testByBase.set(testFile, testFile);
      const baseIndex = new Map<string, string[]>();
      for (const source of sourceCandidates) {
        const key = baseName(source);
        const list = baseIndex.get(key) ?? [];
        list.push(source);
        baseIndex.set(key, list);
      }

      const graph = createDependencyGraph();
      await graph.build(info);

      const coverage: Record<string, string[]> = {};
      for (const file of info.files.filter(f => baseName(f.path) === "lcov.info")) {
        const text = contents.get(file.path) ?? await readText(path.join(root, file.path));
        if (!text) continue;
        Object.assign(coverage, parseLcovRelations(text, testByBase, fileSet));
      }

      testToSource = new Map();
      for (const testFile of [...testFiles].sort((a, b) => a.localeCompare(b))) {
        const sources = new Set<string>();
        const inline = !info.files.find(f => f.path === testFile)?.isTest;
        if (inline) sources.add(testFile);
        for (const dep of graph.getDependencies(testFile)) {
          if (!testFiles.has(dep) || dep === testFile) sources.add(dep);
        }
        if (!inline) {
          for (const source of baseIndex.get(baseName(testFile)) ?? []) {
            if (testStem(source) === testStem(testFile)) sources.add(source);
          }
          const stem = testStem(testFile);
          if (stem) {
            for (const source of sourceCandidates) {
              if (testStem(source) === stem) sources.add(source);
            }
          }
        }
        for (const source of coverage[testFile] ?? []) sources.add(source);
        testToSource.set(testFile, [...sources].sort((a, b) => a.localeCompare(b)));
      }

      sourceToTests = new Map();
      for (const [testFile, sources] of testToSource) {
        for (const source of sources) {
          const list = sourceToTests.get(source) ?? [];
          if (!list.includes(testFile)) list.push(testFile);
          sourceToTests.set(source, list);
        }
      }
      for (const [source, list] of sourceToTests) {
        sourceToTests.set(source, [...list].sort((a, b) => a.localeCompare(b)));
      }

      const snapshot = {
        root,
        testFiles: [...testFiles].sort((a, b) => a.localeCompare(b)),
        testToSource: Object.fromEntries(
          [...testToSource.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, [...v]])
        ),
        sourceToTests: Object.fromEntries(
          [...sourceToTests.entries()].sort((a, b) => a[0].localeCompare(b[0])).map(([k, v]) => [k, [...v]])
        ),
        packages: Object.fromEntries(
          info.files
            .map(f => [f.path, lookupPackage(f.path)] as const)
            .filter((entry): entry is [string, string] => entry[1] !== null)
            .sort((a, b) => a[0].localeCompare(b[0]))
        )
      };
      return {
        ...snapshot,
        testToSource: Object.fromEntries(Object.entries(snapshot.testToSource).map(([k, v]) => [k, [...v]])),
        sourceToTests: Object.fromEntries(Object.entries(snapshot.sourceToTests).map(([k, v]) => [k, [...v]])),
        packages: { ...snapshot.packages }
      };
    },

    getSources(testFile: string): string[] {
      return [...(testToSource.get(normalizeFile(testFile)) ?? [])];
    },

    getTests(sourceFile: string): string[] {
      return [...(sourceToTests.get(normalizeFile(sourceFile)) ?? [])];
    },

    getCargoPackage(file: string): string | null {
      return lookupPackage(file);
    },

    cargoTestCommand(file: string): string | null {
      const name = lookupPackage(file);
      return name ? `cargo test -p ${name}` : null;
    }
  };
}

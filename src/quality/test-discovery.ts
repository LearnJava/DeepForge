import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace, type WorkspaceFile, type WorkspaceInfo } from "../context/scanner.js";

export type TestFramework = "node:test" | "vitest" | "jest" | "cargo" | "pytest" | "go";

export interface TestCommand {
  framework: TestFramework;
  command: string;
  /** Directory relative to the workspace root; "" means the root itself. */
  cwd: string;
}

export interface TestDiscoveryOptions {
  changedFiles?: Array<string | { path: string }>;
}

export interface TestDiscoveryResult {
  commands: TestCommand[];
  testFiles: string[];
  /** Changed file path -> related test files (empty array when none matched). */
  changedFileTests: Record<string, string[]>;
}

function normalizePath(value: string): string {
  return value.trim().replace(/\\/g, "/").replace(/^\.\//, "").replace(/^\/+/, "");
}

function dirOf(relPath: string): string {
  const idx = relPath.lastIndexOf("/");
  return idx === -1 ? "" : relPath.slice(0, idx);
}

function baseName(relPath: string): string {
  return relPath.slice(relPath.lastIndexOf("/") + 1);
}

function stripExtension(name: string): string {
  const idx = name.lastIndexOf(".");
  return idx <= 0 ? name : name.slice(0, idx);
}

function globToRegex(pattern: string): RegExp {
  const escaped = pattern.replace(/[.+^${}()|[\]\\]/g, "\\$&").replace(/\*/g, "[^/]+").replace(/\?/g, "[^/]");
  return new RegExp(`^${escaped}$`);
}

function parseCargoWorkspaceMembers(content: string): string[] | null {
  const section = content.match(/\[workspace\]([\s\S]*?)(?:\n\[|$)/);
  if (!section) return null;
  const members = section[1]!.match(/members\s*=\s*\[([\s\S]*?)\]/);
  if (!members) return [];
  const out: string[] = [];
  for (const m of members[1]!.matchAll(/"([^"]+)"/g)) out.push(m[1]!);
  return out;
}

function parseCargoPackageName(content: string): string | undefined {
  const section = content.match(/\[package\]([\s\S]*?)(?:\n\[|$)/);
  if (!section) return undefined;
  return section[1]!.match(/^\s*name\s*=\s*"([^"]+)"/m)?.[1];
}

async function readText(absPath: string): Promise<string | undefined> {
  try {
    return await fs.readFile(absPath, "utf8");
  } catch {
    return undefined;
  }
}

async function discoverCargo(root: string, info: WorkspaceInfo, commands: TestCommand[]): Promise<void> {
  const manifests = info.manifests.filter(m => baseName(m) === "Cargo.toml");
  if (manifests.length === 0) return;
  const rootManifest = manifests.includes("Cargo.toml") ? "Cargo.toml" : manifests[0]!;
  if (rootManifest !== "Cargo.toml") {
    commands.push({ framework: "cargo", command: "cargo test", cwd: dirOf(rootManifest) });
    return;
  }
  const content = await readText(path.join(root, "Cargo.toml"));
  const memberPatterns = content ? parseCargoWorkspaceMembers(content) : null;
  if (!memberPatterns || memberPatterns.length === 0) {
    commands.push({ framework: "cargo", command: "cargo test", cwd: "" });
    return;
  }

  const memberManifests = manifests
    .filter(m => m !== "Cargo.toml")
    .filter(m => {
      const dir = dirOf(m);
      return memberPatterns.some(raw => globToRegex(normalizePath(raw).replace(/\/+$/, "")).test(dir));
    })
    .sort();
  if (memberManifests.length === 0) {
    commands.push({ framework: "cargo", command: "cargo test", cwd: "" });
    return;
  }
  for (const manifest of memberManifests) {
    const text = await readText(path.join(root, manifest));
    const dir = dirOf(manifest);
    const name = (text ? parseCargoPackageName(text) : undefined) ?? baseName(dir);
    commands.push({ framework: "cargo", command: `cargo test -p ${name}`, cwd: "" });
  }
}

function detectNodeFramework(pkg: Record<string, unknown>, testFiles: WorkspaceFile[], cwd: string): TestFramework | undefined {
  const deps = {
    ...(pkg.dependencies as Record<string, unknown> | undefined),
    ...(pkg.devDependencies as Record<string, unknown> | undefined),
    ...(pkg.peerDependencies as Record<string, unknown> | undefined)
  } as Record<string, unknown>;
  const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
  const script = typeof scripts.test === "string" ? scripts.test : "";
  if (deps.vitest !== undefined || /\bvitest\b/.test(script)) return "vitest";
  if (deps.jest !== undefined || /\bjest\b/.test(script)) return "jest";
  if (/\bnode\s+--test\b|\btsx\s+--test\b|\bnode:test\b|--test\b/.test(script)) return "node:test";
  const hasTests = testFiles.some(f => {
    const dir = dirOf(f.path);
    return cwd === "" ? true : dir === cwd || dir.startsWith(`${cwd}/`);
  });
  if (hasTests && (deps.typescript !== undefined || /\btest\b/.test(script))) return "node:test";
  return undefined;
}

async function discoverNode(root: string, info: WorkspaceInfo, commands: TestCommand[]): Promise<void> {
  const packages = info.files.filter(f => baseName(f.path) === "package.json");
  for (const file of packages.sort((a, b) => a.path.localeCompare(b.path))) {
    const cwd = dirOf(file.path);
    const text = await readText(path.join(root, file.path));
    if (!text) continue;
    let pkg: Record<string, unknown>;
    try {
      pkg = JSON.parse(text) as Record<string, unknown>;
    } catch {
      continue;
    }
    const testFiles = info.files.filter(f => {
      const dir = dirOf(f.path);
      return f.language === "typescript" || f.language === "javascript"
        ? cwd === "" ? true : dir === cwd || dir.startsWith(`${cwd}/`)
        : false;
    });
    const framework = detectNodeFramework(pkg, testFiles, cwd);
    if (!framework) continue;
    const scripts = (pkg.scripts ?? {}) as Record<string, unknown>;
    const command = typeof scripts.test === "string" && scripts.test.trim()
      ? "npm test"
      : framework === "vitest" ? "npx vitest run" : framework === "jest" ? "npx jest" : "node --test";
    commands.push({ framework, command, cwd });
  }
}

function discoverPytest(root: string, info: WorkspaceInfo, commands: TestCommand[]): void {
  const hasConfig = info.manifests.some(m => ["pyproject.toml", "pytest.ini", "setup.cfg", "requirements.txt"].includes(baseName(m)));
  const hasPythonTests = info.files.some(f => f.language === "python" && f.isTest);
  if (!hasConfig && !hasPythonTests) return;
  commands.push({ framework: "pytest", command: "pytest", cwd: "" });
}

function discoverGo(info: WorkspaceInfo, commands: TestCommand[]): void {
  for (const manifest of info.manifests.filter(m => baseName(m) === "go.mod").sort()) {
    commands.push({ framework: "go", command: "go test ./...", cwd: dirOf(manifest) });
  }
}

function collectTestFiles(info: WorkspaceInfo, commands: TestCommand[]): string[] {
  const frameworks = new Set(commands.map(c => c.framework));
  const out = new Set<string>();
  for (const file of info.files) {
    if (!file.isTest) continue;
    if (frameworks.has("cargo") && file.language === "rust") out.add(file.path);
    if ((frameworks.has("node:test") || frameworks.has("vitest") || frameworks.has("jest")) &&
      (file.language === "typescript" || file.language === "javascript")) out.add(file.path);
    if (frameworks.has("pytest") && file.language === "python") out.add(file.path);
    if (frameworks.has("go") && file.language === "go") out.add(file.path);
  }
  return [...out].sort();
}

function relatedTests(changed: string, testFiles: string[]): string[] {
  if (testFiles.includes(changed)) return [changed];
  const stem = stripExtension(baseName(changed));
  if (!stem) return [];
  const matches = testFiles.filter(testFile => {
    const testStem = stripExtension(baseName(testFile));
    return testStem.toLowerCase().includes(stem.toLowerCase());
  });
  return matches.sort();
}

/** Discovers test commands and test files for a workspace without running anything. */
export async function discoverTests(
  workspace: string,
  options: TestDiscoveryOptions = {}
): Promise<TestDiscoveryResult> {
  const root = path.resolve(workspace);
  const info = await scanWorkspace(root);
  const commands: TestCommand[] = [];

  await discoverCargo(root, info, commands);
  await discoverNode(root, info, commands);
  discoverPytest(root, info, commands);
  discoverGo(info, commands);

  const testFiles = collectTestFiles(info, commands);
  const changedFileTests: Record<string, string[]> = {};
  for (const entry of options.changedFiles ?? []) {
    const raw = typeof entry === "string" ? entry : entry.path;
    if (!raw) continue;
    const changed = normalizePath(raw);
    changedFileTests[changed] = relatedTests(changed, testFiles);
  }

  return { commands, testFiles, changedFileTests };
}

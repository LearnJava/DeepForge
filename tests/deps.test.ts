import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createDependencyGraph } from "../src/intelligence/deps.js";
import { scanWorkspace } from "../src/context/scanner.js";
import { buildRepoMap } from "../src/context/repo-map.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("direct imports", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", [
    "import { b } from \"./b.js\";",
    "import fs from \"node:fs\";",
    "import {",
    "  c",
    "} from \"./dir/c.js\";",
    "export function a() { return b(); }"
  ].join("\n"));
  await write(ws, "src/b.ts", "export function b() { return 1; }\n");
  await write(ws, "src/dir/c.ts", "export const c = 1;\n");
  await write(ws, "src/main.rs", [
    "use crate::engine::Engine;",
    "mod helper;",
    "// use crate::ignored::Nope;",
    "pub fn run(e: Engine) {}"
  ].join("\n"));
  await write(ws, "src/engine.rs", "pub struct Engine {}\n");
  await write(ws, "src/helper.rs", "pub fn help() {}\n");
  await write(ws, "src/ignored.rs", "pub struct Nope {}\n");

  const graph = createDependencyGraph();
  const snap = await graph.build(ws);
  assert.deepEqual(graph.getDependencies("src/a.ts"), ["src/b.ts", "src/dir/c.ts"]);
  assert.deepEqual(graph.getDependencies("src/main.rs"), ["src/engine.rs", "src/helper.rs"]);
  assert.deepEqual(snap.dependencies["src/a.ts"], ["src/b.ts", "src/dir/c.ts"]);
});

test("transitive dependents", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/c.ts", "export const c = 1;\n");
  await write(ws, "src/b.ts", "import { c } from \"./c.js\";\nexport const b = c;\n");
  await write(ws, "src/a.ts", "import { b } from \"./b.js\";\nexport const a = b;\n");
  await write(ws, "src/unrelated.ts", "export const u = 1;\n");
  await write(ws, "src/lib.rs", "mod cycle_a;\npub use crate::cycle_a::A;\n");
  await write(ws, "src/cycle_a.rs", "use super::cycle_b::B;\npub struct A;\n");
  await write(ws, "src/cycle_b.rs", "use super::cycle_a::A;\npub struct B;\n");

  const graph = createDependencyGraph();
  await graph.build(ws);
  assert.deepEqual(graph.getDependents("src/c.ts"), ["src/b.ts"]);
  assert.deepEqual(graph.getTransitiveDependents("src/c.ts"), ["src/a.ts", "src/b.ts"]);
  assert.deepEqual(graph.getTransitiveDependents("src/unrelated.ts"), []);
  assert.deepEqual(graph.getTransitiveDependents("src/cycle_a.rs"), ["src/cycle_b.rs", "src/lib.rs"]);
  assert.deepEqual(graph.getTransitiveDependents("src/cycle_b.rs"), ["src/cycle_a.rs", "src/lib.rs"]);
  assert.deepEqual(graph.getTransitiveDependents("src/a.ts"), []);
});

test("impact report", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/c.ts", "export const c = 1;\n");
  await write(ws, "src/b.ts", "import { c } from \"./c.js\";\nexport const b = c;\n");
  await write(ws, "src/a.ts", "import { b } from \"./b.js\";\nexport const a = b;\n");
  await write(ws, "package.json", "{}\n");

  const info = await scanWorkspace(ws);
  const graph = createDependencyGraph();
  await graph.build(info);
  const report = graph.impact("src/c.ts");
  assert.deepEqual(report.changedFiles, ["src/c.ts"]);
  assert.deepEqual(report.directDependents, ["src/b.ts"]);
  assert.deepEqual(report.transitiveDependents, ["src/a.ts", "src/b.ts"]);
  assert.deepEqual(report.affectedFiles, ["src/a.ts", "src/b.ts", "src/c.ts"]);
  assert.equal(report.repoMap.hash, buildRepoMap(info).hash);
  assert.match(report.repoMap.text, /# Repository Map/);

  const multi = graph.impact(["src/a.ts", "src/c.ts"]);
  assert.deepEqual(multi.changedFiles, ["src/a.ts", "src/c.ts"]);
  assert.deepEqual(multi.directDependents, ["src/b.ts"]);
});

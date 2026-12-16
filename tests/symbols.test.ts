import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createSymbolIndex } from "../src/intelligence/symbols.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("indexes rust struct/trait/impl", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/lib.rs", [
    "pub struct Engine {",
    "    name: String,",
    "}",
    "pub trait Runnable {",
    "    fn run(&self);",
    "}",
    "impl Runnable for Engine {",
    "    fn run(&self) {}",
    "}",
    "enum State { Idle, Busy }",
    "mod inner;"
  ].join("\n"));
  const idx = createSymbolIndex();
  const entries = await idx.build(ws);
  const names = entries.map(e => `${e.kind}:${e.name}`);
  assert.ok(names.includes("struct:Engine"));
  assert.ok(names.includes("trait:Runnable"));
  assert.ok(names.includes("impl:Engine"));
  assert.ok(names.includes("fn:run"));
  assert.ok(names.includes("enum:State"));
  assert.ok(names.includes("mod:inner"));
  const engine = idx.find("Engine").find(e => e.kind === "struct")!;
  assert.equal(engine.file, "src/lib.rs");
  assert.equal(engine.line, 1);
  assert.equal(engine.exported, true);
});

test("indexes ts function/class", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/app.ts", [
    "export function start(): void {}",
    "export class Server {}",
    "interface Config { port: number }",
    "export type Mode = \"dev\" | \"prod\";",
    "export enum Level { Info }",
    "export const version = \"1.0.0\";",
    "function internal() {}"
  ].join("\n"));
  const idx = createSymbolIndex();
  const entries = await idx.build(ws);
  const names = entries.map(e => `${e.kind}:${e.name}`);
  assert.ok(names.includes("function:start"));
  assert.ok(names.includes("class:Server"));
  assert.ok(names.includes("interface:Config"));
  assert.ok(names.includes("type:Mode"));
  assert.ok(names.includes("enum:Level"));
  assert.ok(names.includes("variable:version"));
  assert.equal(idx.find("start")[0]?.exported, true);
  assert.equal(idx.find("internal")[0]?.exported, false);
  assert.equal(idx.find("Server")[0]?.line, 2);
});

test("find by name", async () => {
  const ws = await tempWorkspace();
  await write(ws, "a.ts", "export function alpha() { return beta(); }\n");
  await write(ws, "b.ts", "export function beta() {}\n");
  const idx = createSymbolIndex();
  await idx.build(ws);
  const found = idx.find("beta");
  assert.equal(found.length, 1);
  assert.equal(found[0]?.file, "b.ts");
  assert.equal(found[0]?.kind, "function");
  assert.deepEqual(idx.find("missing"), []);
});

test("tracks symbol dependencies and dependents", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/a.ts", [
    "import { helper } from \"./b.js\";",
    "export function main() { return helper(); }",
    "export function unused() { return 1; }"
  ].join("\n"));
  await write(ws, "src/b.ts", "export function helper() {}\n");
  const idx = createSymbolIndex();
  await idx.build(ws);
  assert.deepEqual(idx.find("main")[0]?.dependencies, ["helper"]);
  assert.deepEqual(idx.find("helper")[0]?.usedBy, ["main"]);
  assert.deepEqual(idx.getDependencies("main").map(e => e.name), ["helper"]);
  assert.deepEqual(idx.getDependents("helper").map(e => e.name), ["main"]);
});

test("tracks rust use dependencies and ignores comments", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/lib.rs", [
    "use crate::engine::Engine;",
    "// pub fn commented() {}",
    "pub fn run(e: Engine) {}"
  ].join("\n"));
  await write(ws, "src/engine.rs", "pub struct Engine {}\n");
  const idx = createSymbolIndex();
  await idx.build(ws);
  assert.equal(idx.find("commented").length, 0);
  assert.deepEqual(idx.find("run")[0]?.dependencies, ["Engine"]);
  assert.deepEqual(idx.getDependents("Engine").map(e => e.name), ["run"]);
});

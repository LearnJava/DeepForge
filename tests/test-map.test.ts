import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { createTestToSourceMap } from "../src/intelligence/test-map.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("maps test to source", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/math.ts", "export function add(a: number, b: number) { return a + b; }\n");
  await write(ws, "src/unused.ts", "export const unused = 1;\n");
  await write(ws, "tests/math.test.ts", [
    "import { add } from \"../src/math.js\";",
    "console.log(add(1, 2));"
  ].join("\n"));
  await write(ws, "src/naming.ts", "export const naming = 1;\n");
  await write(ws, "tests/naming.spec.ts", "export {};\n");
  await write(ws, "src/lib.rs", [
    "pub fn value() -> i32 { 1 }",
    "#[cfg(test)]",
    "mod tests {"
  ].join("\n"));
  await write(ws, "tests/covered.test.ts", "export {};\n");
  await write(ws, "src/covered.ts", "export const covered = 1;\n");
  await write(ws, "coverage/lcov.info", [
    "TN:tests/covered.test.ts",
    "SF:src/covered.ts",
    "LF:1",
    "LH:1",
    "end_of_record"
  ].join("\n"));

  const map = createTestToSourceMap();
  const snap = await map.build(ws);
  assert.deepEqual(map.getSources("tests/math.test.ts"), ["src/math.ts"]);
  assert.deepEqual(map.getSources("tests/naming.spec.ts"), ["src/naming.ts"]);
  assert.deepEqual(map.getSources("tests/covered.test.ts"), ["src/covered.ts"]);
  assert.deepEqual(map.getTests("src/math.ts"), ["tests/math.test.ts"]);
  assert.deepEqual(map.getSources("src/lib.rs"), ["src/lib.rs"]);
  assert.deepEqual(map.getTests("src/lib.rs"), ["src/lib.rs"]);
  assert.deepEqual(snap.testToSource["tests/math.test.ts"], ["src/math.ts"]);
  assert.deepEqual(snap.sourceToTests["src/math.ts"], ["tests/math.test.ts"]);
});

test("cargo -p mapping", async () => {
  const ws = await tempWorkspace();
  await write(ws, "Cargo.toml", [
    "[workspace]",
    "members = [\"crates/*\"]",
    "resolver = \"2\""
  ].join("\n") + "\n");
  await write(ws, "crates/lumen-core/Cargo.toml", "[package]\nname = \"lumen-core\"\nversion = \"0.1.0\"\n");
  await write(ws, "crates/lumen-core/src/engine.rs", "pub struct Engine;\npub fn run() {}\n");
  await write(ws, "crates/lumen-core/src/lib.rs", "pub mod engine;\n");
  await write(ws, "crates/lumen-core/tests/engine_test.rs", [
    "use lumen_core::engine::Engine;",
    "#[test]",
    "fn runs() { let _ = Engine; }"
  ].join("\n"));
  await write(ws, "crates/lumen-utils/Cargo.toml", "[package]\nname = \"lumen-utils\"\n");
  await write(ws, "crates/lumen-utils/src/lib.rs", "pub fn util() {}\n");

  const map = createTestToSourceMap();
  const snap = await map.build(ws);
  assert.equal(map.getCargoPackage("crates/lumen-core/src/engine.rs"), "lumen-core");
  assert.equal(map.getCargoPackage("crates/lumen-core/tests/engine_test.rs"), "lumen-core");
  assert.equal(map.getCargoPackage("crates/lumen-utils/src/lib.rs"), "lumen-utils");
  assert.equal(map.cargoTestCommand("crates/lumen-core/tests/engine_test.rs"), "cargo test -p lumen-core");
  assert.equal(map.cargoTestCommand("crates/lumen-utils/src/lib.rs"), "cargo test -p lumen-utils");
  assert.equal(snap.packages["crates/lumen-core/src/engine.rs"], "lumen-core");
  assert.deepEqual(map.getSources("crates/lumen-core/tests/engine_test.rs"), ["crates/lumen-core/src/engine.rs"]);
});

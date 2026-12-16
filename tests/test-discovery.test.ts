import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { discoverTests } from "../src/quality/test-discovery.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("detects cargo workspace", async () => {
  const ws = await tempWorkspace();
  await write(ws, "Cargo.toml", "[workspace]\nmembers = [\"crates/*\"]\nresolver = \"2\"\n");
  await write(ws, "crates/alpha/Cargo.toml", "[package]\nname = \"alpha\"\nversion = \"0.1.0\"\n");
  await write(ws, "crates/alpha/src/lib.rs", "pub fn a() {}\n");
  await write(ws, "crates/alpha/tests/alpha_test.rs", "#[test] fn works() {}\n");
  await write(ws, "crates/beta/Cargo.toml", "[package]\nname = \"beta\"\nversion = \"0.1.0\"\n");
  await write(ws, "crates/beta/src/lib.rs", "pub fn b() {}\n");
  await write(ws, "crates/beta/tests/beta.rs", "#[test] fn works() {}\n");

  const result = await discoverTests(ws);
  const cargo = result.commands.filter(c => c.framework === "cargo");
  assert.deepEqual(cargo.map(c => c.command).sort(), ["cargo test -p alpha", "cargo test -p beta"]);
  assert.ok(result.testFiles.includes("crates/alpha/tests/alpha_test.rs"));
  assert.ok(result.testFiles.includes("crates/beta/tests/beta.rs"));
});

test("detects node:test", async () => {
  const ws = await tempWorkspace();
  await write(ws, "package.json", JSON.stringify({
    name: "fixture",
    scripts: { test: "tsx --test tests/" },
    devDependencies: { tsx: "^4.0.0" }
  }));
  await write(ws, "src/math.ts", "export const add = (a: number, b: number) => a + b;\n");
  await write(ws, "tests/math.test.ts", "import { test } from \"node:test\";\ntest(\"adds\", () => {});\n");

  const result = await discoverTests(ws);
  const node = result.commands.find(c => c.framework === "node:test");
  assert.ok(node, "node:test should be detected");
  assert.equal(node.command, "npm test");
  assert.equal(node.cwd, "");
  assert.deepEqual(result.testFiles, ["tests/math.test.ts"]);
});

test("detects vitest and jest from package.json", async () => {
  const vitestWs = await tempWorkspace();
  await write(vitestWs, "package.json", JSON.stringify({
    scripts: { test: "vitest run" },
    devDependencies: { vitest: "^1.0.0" }
  }));
  const vitest = await discoverTests(vitestWs);
  assert.equal(vitest.commands[0]?.framework, "vitest");
  assert.equal(vitest.commands[0]?.command, "npm test");

  const jestWs = await tempWorkspace();
  await write(jestWs, "package.json", JSON.stringify({
    scripts: { test: "jest" },
    devDependencies: { jest: "^29.0.0" }
  }));
  const jest = await discoverTests(jestWs);
  assert.equal(jest.commands[0]?.framework, "jest");
  assert.equal(jest.commands[0]?.command, "npm test");
});

test("maps tests to changed files", async () => {
  const ws = await tempWorkspace();
  await write(ws, "package.json", JSON.stringify({
    scripts: { test: "tsx --test tests/" },
    devDependencies: { tsx: "^4.0.0" }
  }));
  await write(ws, "src/math.ts", "export const add = (a: number, b: number) => a + b;\n");
  await write(ws, "src/strings.ts", "export const upper = (s: string) => s.toUpperCase();\n");
  await write(ws, "tests/math.test.ts", "import { test } from \"node:test\";\n");
  await write(ws, "tests/strings.test.ts", "import { test } from \"node:test\";\n");

  const result = await discoverTests(ws, {
    changedFiles: ["src/math.ts", { path: "tests/strings.test.ts" }]
  });
  assert.deepEqual(result.changedFileTests, {
    "src/math.ts": ["tests/math.test.ts"],
    "tests/strings.test.ts": ["tests/strings.test.ts"]
  });
});

test("detects pytest and go test", async () => {
  const pyWs = await tempWorkspace();
  await write(pyWs, "pyproject.toml", "[tool.pytest.ini_options]\n");
  await write(pyWs, "pkg/calc.py", "def add(a, b): return a + b\n");
  await write(pyWs, "tests/test_calc.py", "def test_add(): pass\n");
  const py = await discoverTests(pyWs, { changedFiles: ["pkg/calc.py"] });
  assert.ok(py.commands.some(c => c.framework === "pytest" && c.command === "pytest"));
  assert.deepEqual(py.testFiles, ["tests/test_calc.py"]);
  assert.deepEqual(py.changedFileTests["pkg/calc.py"], ["tests/test_calc.py"]);

  const goWs = await tempWorkspace();
  await write(goWs, "go.mod", "module example.com/demo\n\ngo 1.22\n");
  await write(goWs, "pkg/calc.go", "package pkg\n");
  await write(goWs, "pkg/calc_test.go", "package pkg\n");
  const go = await discoverTests(goWs, { changedFiles: ["pkg/calc.go"] });
  assert.ok(go.commands.some(c => c.framework === "go" && c.command === "go test ./..."));
  assert.deepEqual(go.testFiles, ["pkg/calc_test.go"]);
  assert.deepEqual(go.changedFileTests["pkg/calc.go"], ["pkg/calc_test.go"]);
});

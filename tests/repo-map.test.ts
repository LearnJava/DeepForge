import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace } from "../src/context/scanner.js";
import { buildRepoMap, workspaceInputHash, type RepoMapCache } from "../src/context/repo-map.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("contains entry point", async () => {
  const ws = await tempWorkspace();
  await write(ws, "package.json", "{\"name\":\"demo\"}\n");
  await write(ws, "src/index.ts", "export const main = () => {};\n");
  await write(ws, "src/util/math.ts", "export const add = (a: number, b: number) => a + b;\n");
  await write(ws, "README.md", "# demo\n");

  const info = await scanWorkspace(ws);
  const map = buildRepoMap(info);
  assert.match(map.text, /src\/index\.ts/);
  assert.match(map.text, /package\.json/);
  assert.match(map.text, /typescript:2/);
  assert.match(map.text, /Entry points/);
});

test("within token budget", async () => {
  const ws = await tempWorkspace();
  for (let d = 0; d < 30; d++) {
    for (let f = 0; f < 20; f++) {
      await write(ws, `pkg${d}/src/mod${f}/file${f}.ts`, `export const v${f} = ${f};\n`);
    }
  }
  const info = await scanWorkspace(ws);
  const map = buildRepoMap(info, { maxTokens: 2000 });
  assert.ok(map.estimatedTokens <= 2000, `tokens=${map.estimatedTokens}`);
  assert.ok(map.text.length <= 2000 * 4);

  const tight = buildRepoMap(info, { maxTokens: 120 });
  assert.ok(tight.estimatedTokens <= 120);
  assert.match(tight.text, /\.\.\.\[truncated\]/);

  const tiny = buildRepoMap(info, { maxTokens: 20 });
  assert.ok(tiny.estimatedTokens <= 20);
});

test("invalidates on hash change", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/index.ts", "export const x = 1;\n");
  const cache: RepoMapCache = new Map();

  const first = buildRepoMap(await scanWorkspace(ws), { cache });
  assert.equal(first.cached, false);
  const second = buildRepoMap(await scanWorkspace(ws), { cache });
  assert.equal(second.cached, true);
  assert.equal(second.text, first.text);

  await write(ws, "src/cli.ts", "export const cli = () => {};\n");
  const changed = await scanWorkspace(ws);
  assert.notEqual(workspaceInputHash(changed), first.hash);
  const third = buildRepoMap(changed, { cache });
  assert.equal(third.cached, false);
  assert.notEqual(third.hash, first.hash);
  assert.match(third.text, /src\/cli\.ts/);
});

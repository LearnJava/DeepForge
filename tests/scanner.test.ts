import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { scanWorkspace, type ScanCache } from "../src/context/scanner.js";
import { loadConfig } from "../src/config.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string | Buffer): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

test("respects gitignore", async () => {
  const ws = await tempWorkspace();
  await write(ws, ".gitignore", "ignored.txt\nignored-dir/\n*.log\n!keep.log\n");
  await write(ws, ".deepforgeignore", "secret.md\n");
  await write(ws, "src/app.ts", "export const x = 1;\n");
  await write(ws, "ignored.txt", "no\n");
  await write(ws, "ignored-dir/nested.ts", "no\n");
  await write(ws, "debug.log", "no\n");
  await write(ws, "keep.log", "yes\n");
  await write(ws, "secret.md", "no\n");
  await write(ws, "node_modules/pkg/index.js", "no\n");
  await write(ws, "dist/out.js", "no\n");

  const info = await scanWorkspace(ws);
  const paths = info.files.map(f => f.path).filter(p => p !== ".gitignore" && p !== ".deepforgeignore");
  assert.deepEqual(paths, ["keep.log", "src/app.ts"]);
  assert.equal(info.truncated, false);
});

test("skips binaries", async () => {
  const ws = await tempWorkspace();
  await write(ws, "image.png", Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x00, 0x01, 0x02]));
  await write(ws, "notes.txt", "plain text\n");

  const info = await scanWorkspace(ws);
  assert.deepEqual(info.files.map(f => f.path), ["notes.txt"]);
});

test("marks large files", async () => {
  const ws = await tempWorkspace();
  await write(ws, "big.txt", "x".repeat(200));
  await write(ws, "small.txt", "x");

  const info = await scanWorkspace(ws, { limits: { largeFileBytes: 100 } });
  const big = info.files.find(f => f.path === "big.txt");
  const small = info.files.find(f => f.path === "small.txt");
  assert.equal(big?.large, true);
  assert.equal(small?.large, false);
  assert.equal(big?.size, 200);
  assert.match(big?.hash ?? "", /^[0-9a-f]{64}$/);
});

test("enforces limits", async () => {
  const ws = await tempWorkspace();
  for (let i = 0; i < 5; i++) await write(ws, `f${i}.txt`, String(i));
  await write(ws, "a/b/c/deep.txt", "deep");

  const byFiles = await scanWorkspace(ws, { limits: { maxFiles: 2 } });
  assert.ok(byFiles.files.length <= 2);
  assert.equal(byFiles.totalFiles, byFiles.files.length);
  assert.equal(byFiles.truncated, true);

  const byDepth = await scanWorkspace(ws, { limits: { maxDepth: 1 } });
  assert.ok(!byDepth.files.some(f => f.path === "a/b/c/deep.txt"));
  assert.ok(byDepth.files.some(f => f.path === "a/b/c/deep.txt") === false);
  assert.equal(byDepth.truncated, true);

  let tick = 0;
  const byTimeout = await scanWorkspace(ws, {
    limits: { timeoutMs: 10 },
    now: () => (tick += 20)
  });
  assert.equal(byTimeout.truncated, true);
  assert.ok(byTimeout.files.length < 5);

  const prev = process.env.DEEPFORGE_SCANNER_MAX_FILES;
  const prevDepth = process.env.DEEPFORGE_SCANNER_MAX_DEPTH;
  const prevTimeout = process.env.DEEPFORGE_SCANNER_TIMEOUT_MS;
  const prevLarge = process.env.DEEPFORGE_SCANNER_LARGE_FILE_BYTES;
  process.env.DEEPFORGE_SCANNER_MAX_FILES = "7";
  process.env.DEEPFORGE_SCANNER_MAX_DEPTH = "3";
  process.env.DEEPFORGE_SCANNER_TIMEOUT_MS = "1234";
  process.env.DEEPFORGE_SCANNER_LARGE_FILE_BYTES = "999";
  try {
    const cfg = loadConfig(ws);
    assert.deepEqual(cfg.scanner, { maxFiles: 7, maxDepth: 3, timeoutMs: 1234, largeFileBytes: 999 });
  } finally {
    if (prev === undefined) delete process.env.DEEPFORGE_SCANNER_MAX_FILES;
    else process.env.DEEPFORGE_SCANNER_MAX_FILES = prev;
    if (prevDepth === undefined) delete process.env.DEEPFORGE_SCANNER_MAX_DEPTH;
    else process.env.DEEPFORGE_SCANNER_MAX_DEPTH = prevDepth;
    if (prevTimeout === undefined) delete process.env.DEEPFORGE_SCANNER_TIMEOUT_MS;
    else process.env.DEEPFORGE_SCANNER_TIMEOUT_MS = prevTimeout;
    if (prevLarge === undefined) delete process.env.DEEPFORGE_SCANNER_LARGE_FILE_BYTES;
    else process.env.DEEPFORGE_SCANNER_LARGE_FILE_BYTES = prevLarge;
  }
});

test("detects rust workspace", async () => {
  const ws = await tempWorkspace();
  await write(ws, "Cargo.toml", "[workspace]\nmembers = [\"crates/*\"]\nresolver = \"2\"\n");
  await write(ws, "crates/a/Cargo.toml", "[package]\nname = \"a\"\nversion = \"0.1.0\"\n");
  await write(ws, "crates/a/src/lib.rs", "pub fn a() {}\n");
  await write(ws, "crates/a/tests/it.rs", "#[test] fn works() {}\n");
  await write(ws, "target/debug/junk.rs", "no\n");

  const info = await scanWorkspace(ws);
  assert.ok(info.manifests.includes("Cargo.toml"));
  assert.ok(info.manifests.includes("crates/a/Cargo.toml"));
  assert.ok(info.languages.rust && info.languages.rust >= 2);
  const lib = info.files.find(f => f.path === "crates/a/src/lib.rs");
  assert.equal(lib?.language, "rust");
  assert.equal(lib?.isTest, false);
  const it = info.files.find(f => f.path === "crates/a/tests/it.rs");
  assert.equal(it?.isTest, true);
  assert.ok(!info.files.some(f => f.path.startsWith("target/")));
});

test("incremental by hash", async () => {
  const ws = await tempWorkspace();
  await write(ws, "same.ts", "export const same = true;\n");
  await write(ws, "changed.ts", "export const v = 1;\n");
  const cache: ScanCache = new Map();

  const first = await scanWorkspace(ws, { cache });
  const same1 = first.files.find(f => f.path === "same.ts")!;
  const changed1 = first.files.find(f => f.path === "changed.ts")!;

  // Same size, new content and mtime: cache misses and hash changes.
  await write(ws, "changed.ts", "export const v = 2;\n");
  const future = new Date(Date.now() + 5000);
  await fs.utimes(path.join(ws, "changed.ts"), future, future);
  const second = await scanWorkspace(ws, { cache });
  const same2 = second.files.find(f => f.path === "same.ts")!;
  const changed2 = second.files.find(f => f.path === "changed.ts")!;
  assert.equal(same2.hash, same1.hash);
  assert.notEqual(changed2.hash, changed1.hash);

  // Cache hit on matching size+mtime reuses the stored hash without re-hashing.
  const stat = await fs.stat(path.join(ws, "same.ts"));
  cache.set(path.join(ws, "same.ts"), { size: stat.size, mtimeMs: stat.mtimeMs, hash: "cached-hash" });
  const third = await scanWorkspace(ws, { cache });
  assert.equal(third.files.find(f => f.path === "same.ts")!.hash, "cached-hash");
});

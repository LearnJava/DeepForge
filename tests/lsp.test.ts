import { test } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { loadConfig } from "../src/config.js";
import {
  createLspProvider,
  isReadOnlyLspMethod,
  READ_ONLY_LSP_METHODS
} from "../src/intelligence/lsp.js";
import { tempWorkspace } from "./helpers.js";

async function write(root: string, rel: string, content: string): Promise<void> {
  const file = path.join(root, rel);
  await fs.mkdir(path.dirname(file), { recursive: true });
  await fs.writeFile(file, content);
}

async function writeFakeServer(root: string): Promise<string> {
  const script = path.join(root, "fake-lsp.cjs");
  await fs.writeFile(
    script,
    [
      'const fs = require("fs");',
      "const mode = process.argv[2];",
      "const logPath = process.argv[3];",
      "const log = obj => fs.appendFileSync(logPath, JSON.stringify(obj) + \"\\n\");",
      "let buffer = Buffer.alloc(0);",
      "let pendingHover = null;",
      "function send(obj) {",
      "  const body = Buffer.from(JSON.stringify(obj));",
      "  process.stdout.write(Buffer.concat([Buffer.from(`Content-Length: ${body.length}\\r\\n\\r\\n`), body]));",
      "}",
      "function handle(msg) {",
      "  if (msg.method && msg.id !== undefined) {",
      "    log({ kind: \"request\", method: msg.method, initialize: msg.method === \"initialize\" ? msg.params.capabilities : undefined });",
      "    if (msg.method === \"initialize\") send({ jsonrpc: \"2.0\", id: msg.id, result: { capabilities: {} } });",
      "    else if (msg.method === \"shutdown\") send({ jsonrpc: \"2.0\", id: msg.id, result: null });",
      "    else if (msg.method === \"textDocument/definition\") send({ jsonrpc: \"2.0\", id: msg.id, result: [{ uri: \"file:///mock/src/lib.rs\", range: { start: { line: 0, character: 0 }, end: { line: 0, character: 3 } } }] });",
      "    else if (msg.method === \"textDocument/hover\") {",
      "      if (mode === \"apply-edit\") {",
      "        pendingHover = msg.id;",
      "        send({ jsonrpc: \"2.0\", id: 9001, method: \"workspace/applyEdit\", params: { edit: { changes: {} } } });",
      "      } else {",
      "        send({ jsonrpc: \"2.0\", id: msg.id, result: { contents: { kind: \"plaintext\", value: \"mock hover\" } } });",
      "      }",
      "    }",
      "    else send({ jsonrpc: \"2.0\", id: msg.id, error: { code: -32601, message: \"unsupported\" } });",
      "  } else if (msg.id !== undefined) {",
      "    log({ kind: \"response\", id: msg.id, error: msg.error ?? null });",
      "    if (msg.id === 9001 && pendingHover !== null) {",
      "      send({ jsonrpc: \"2.0\", id: pendingHover, result: { contents: \"mock hover\" } });",
      "      pendingHover = null;",
      "    }",
      "  } else {",
      "    log({ kind: \"notification\", method: msg.method });",
      "  }",
      "}",
      "process.stdin.on(\"data\", chunk => {",
      "  buffer = Buffer.concat([buffer, chunk]);",
      "  while (true) {",
      "    const idx = buffer.indexOf(\"\\r\\n\\r\\n\");",
      "    if (idx < 0) return;",
      "    const hdr = buffer.subarray(0, idx).toString();",
      "    const match = /Content-Length:\\s*(\\d+)/i.exec(hdr);",
      "    const len = Number(match[1]);",
      "    const start = idx + 4;",
      "    if (buffer.length < start + len) return;",
      "    const body = buffer.subarray(start, start + len).toString();",
      "    buffer = buffer.subarray(start + len);",
      "    handle(JSON.parse(body));",
      "  }",
      "});",
      "process.stdin.on(\"end\", () => process.exit(0));"
    ].join("\n")
  );
  return script;
}

async function readLog(logPath: string): Promise<Array<Record<string, unknown>>> {
  const raw = await fs.readFile(logPath, "utf8").catch(() => "");
  return raw
    .split("\n")
    .filter(Boolean)
    .map(line => JSON.parse(line) as Record<string, unknown>);
}

test("fallback when unavailable", async () => {
  const ws = await tempWorkspace();
  await write(
    ws,
    "src/lib.rs",
    ["pub struct Engine;", "pub fn run() {", "    let e = Engine;", "}"].join("\n")
  );
  const provider = createLspProvider({
    workspaceRoot: ws,
    enabled: true,
    serverCommand: "deepforge-missing-lsp-binary",
    requestTimeoutMs: 1000
  });
  try {
    assert.equal(await provider.start(), false);
    assert.equal(provider.isAvailable(), false);
    const symbols = await provider.documentSymbol("src/lib.rs");
    assert.ok(symbols.some(symbol => symbol.kind === "struct" && symbol.name === "Engine"));
    assert.ok(symbols.some(symbol => symbol.kind === "fn" && symbol.name === "run"));
    const defs = await provider.definition("src/lib.rs", { line: 2, character: 13 });
    assert.ok(defs.length > 0);
    assert.match(defs[0]!.uri, /src\/lib\.rs$/);
    assert.equal(defs[0]!.range.start.line, 1);
    const hover = await provider.hover("src/lib.rs", { line: 1, character: 8 });
    assert.match(hover ?? "", /fn run/);
    assert.deepEqual(await provider.diagnostics("src/lib.rs"), []);
    assert.equal((await provider.findSymbol("Engine")).length, 1);
  } finally {
    await provider.dispose();
  }
});

test("read-only methods only", async () => {
  const ws = await tempWorkspace();
  await write(ws, "src/lib.rs", "pub fn run() {}\n");
  const server = await writeFakeServer(ws);
  const logPath = path.join(ws, "lsp.log");
  const provider = createLspProvider({
    workspaceRoot: ws,
    enabled: true,
    serverCommand: process.execPath,
    serverArgs: [server, "normal", logPath],
    requestTimeoutMs: 2000
  });
  try {
    assert.equal(await provider.start(), true);
    const defs = await provider.definition("src/lib.rs", { line: 0, character: 8 });
    assert.equal(defs.length, 1);
    await assert.rejects(
      provider.request("textDocument/rename", { textDocument: { uri: "file:///mock/src/lib.rs" }, newName: "x" }),
      /read-only/i
    );
    await assert.rejects(provider.request("workspace/applyEdit", { edit: {} }), /read-only/i);
    assert.equal(isReadOnlyLspMethod("textDocument/rename"), false);
    assert.equal(isReadOnlyLspMethod("workspace/applyEdit"), false);
    const entries = await readLog(logPath);
    const requests = entries
      .filter(entry => entry.kind === "request")
      .map(entry => String(entry.method));
    assert.ok(requests.includes("textDocument/definition"));
    const allowed = new Set<string>(["initialize", "shutdown", ...READ_ONLY_LSP_METHODS]);
    assert.ok(requests.every(method => allowed.has(method)), `unexpected request: ${requests.join(", ")}`);
    assert.ok(!requests.some(method => /rename|applyEdit|executeCommand/.test(method)));
  } finally {
    await provider.dispose();
  }
});

test("no workspace edit", async () => {
  const ws = await tempWorkspace();
  const original = "pub fn run() {}\n";
  await write(ws, "src/lib.rs", original);
  const server = await writeFakeServer(ws);
  const logPath = path.join(ws, "lsp-edit.log");
  const provider = createLspProvider({
    workspaceRoot: ws,
    enabled: true,
    serverCommand: process.execPath,
    serverArgs: [server, "apply-edit", logPath],
    requestTimeoutMs: 2000
  });
  try {
    assert.equal(await provider.start(), true);
    const hover = await provider.hover("src/lib.rs", { line: 0, character: 8 });
    assert.equal(hover, "mock hover");
    const entries = await readLog(logPath);
    const init = entries.find(entry => entry.kind === "request" && entry.method === "initialize");
    const caps = (init?.initialize as { workspace?: { applyEdit?: boolean } } | undefined)?.workspace;
    assert.equal(caps?.applyEdit, false);
    const reply = entries.find(entry => entry.kind === "response" && entry.id === 9001);
    assert.ok(reply, "client must reject server workspace/applyEdit request");
    assert.equal((reply?.error as { code?: number } | null)?.code, -32601);
    assert.equal(await fs.readFile(path.join(ws, "src/lib.rs"), "utf8"), original);
  } finally {
    await provider.dispose();
  }
});

test("intelligence config defaults and env override", async () => {
  const saved = {
    enabled: process.env.DEEPFORGE_INTELLIGENCE_ENABLED,
    lsp: process.env.DEEPFORGE_INTELLIGENCE_LSP_ENABLED
  };
  try {
    delete process.env.DEEPFORGE_INTELLIGENCE_ENABLED;
    delete process.env.DEEPFORGE_INTELLIGENCE_LSP_ENABLED;
    const ws = await tempWorkspace();
    assert.deepEqual(loadConfig(ws).intelligence, { enabled: true, lspEnabled: false });
    process.env.DEEPFORGE_INTELLIGENCE_ENABLED = "false";
    process.env.DEEPFORGE_INTELLIGENCE_LSP_ENABLED = "true";
    assert.deepEqual(loadConfig(ws).intelligence, { enabled: false, lspEnabled: true });
  } finally {
    for (const [key, value] of [
      ["DEEPFORGE_INTELLIGENCE_ENABLED", saved.enabled],
      ["DEEPFORGE_INTELLIGENCE_LSP_ENABLED", saved.lsp]
    ] as const) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  }
});

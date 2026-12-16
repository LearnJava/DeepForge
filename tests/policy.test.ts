import { test as it } from "node:test";
import assert from "node:assert/strict";
import fs from "node:fs/promises";
import path from "node:path";
import { SideEffectPolicy, DEFAULT_FORBIDDEN_PATHS } from "../src/quality/policy.js";
import { loadConfig } from "../src/config.js";
import { readTrace } from "../src/observability/trace.js";
import { SessionStore } from "../src/storage/session-store.js";
import { createDefaultTools } from "../src/tools/index.js";
import {
  fakeTool,
  makeAgent,
  ScriptedProvider,
  tempWorkspace,
  textResult,
  toolCallResult
} from "./helpers.js";

function fakeToolFor(
  name: string,
  category: "write" | "execute",
  onExecute: () => void,
  properties: Record<string, unknown> = {}
): ReturnType<typeof fakeTool> {
  return {
    category,
    definition: {
      type: "function",
      function: {
        name,
        description: `fake ${name}`,
        parameters: { type: "object", properties, additionalProperties: false }
      }
    },
    execute: async () => {
      onExecute();
      return { ok: true, output: "executed" };
    }
  };
}

it("blocks forbidden path", () => {
  const policy = new SideEffectPolicy();
  assert.deepEqual(policy.checkPath(".env"), {
    allowed: false,
    kind: "path",
    target: ".env",
    reason: 'path ".env" matches forbidden path ".env"'
  });
  assert.equal(policy.checkPath(".git/config").allowed, false);
  assert.equal(policy.checkPath("nested/.git/hooks/pre-commit").allowed, false);
  assert.equal(policy.checkPath("src/../.env/local").allowed, false);
  assert.equal(policy.checkPath("C:/repo/.env", "C:/repo").allowed, false);
  assert.equal(policy.checkPath("src/app.ts").allowed, true);
  assert.equal(policy.checkPath(".gitignore").allowed, true);
  assert.equal(
    policy.checkToolCall("apply_patch", { edits: [{ path: "src/a.ts" }, { path: ".env" }] }).allowed,
    false
  );
  assert.deepEqual(DEFAULT_FORBIDDEN_PATHS, [".git", ".env"]);
});

it("blocks disallowed command", () => {
  const policy = new SideEffectPolicy({ allowedCommands: ["npm test", "git status"] });
  assert.deepEqual(policy.checkCommand("npm test"), { allowed: true });
  assert.equal(policy.checkCommand("git status").allowed, true);
  const denied = policy.checkCommand("rm -rf /");
  assert.equal(denied.allowed, false);
  assert.equal(denied.allowed === false && denied.kind, "command");
  assert.equal(policy.checkCommand("npm test -- --watch").allowed, false);

  const globPolicy = new SideEffectPolicy({ allowedCommands: ["npm test*"] });
  assert.equal(globPolicy.checkCommand("npm test -- --watch").allowed, true);
  assert.equal(globPolicy.checkCommand("npm publish").allowed, false);

  const empty = new SideEffectPolicy({ allowedCommands: [] });
  assert.equal(empty.checkCommand("git status").allowed, false);
});

it("allows within policy", () => {
  const policy = new SideEffectPolicy({
    forbiddenPaths: [".git", ".env", "secrets/**"],
    allowedPaths: ["src", "*.md"],
    allowedCommands: ["npm test*"]
  });
  assert.equal(policy.checkPath("src/index.ts").allowed, true);
  assert.equal(policy.checkPath("README.md").allowed, true);
  assert.equal(policy.checkPath("docs/notes.md").allowed, true);
  assert.equal(policy.checkPath("docs/guide.txt").allowed, false);
  assert.equal(policy.checkPath("secrets/key.txt").allowed, false, "forbidden wins over allowed");
  assert.equal(policy.checkPath("src/.env").allowed, false);
  assert.equal(policy.checkCommand("npm test -- --runInBand").allowed, true);

  const defaultPolicy = new SideEffectPolicy();
  assert.equal(defaultPolicy.checkCommand("anything goes").allowed, true);
  assert.equal(defaultPolicy.checkPath("anything/inside.ts").allowed, true);
});

it("blocks write and command calls in Agent.run and emits trace", async () => {
  const ws = await tempWorkspace();
  const sessionId = "policy-blocked";
  let commandExecuted = false;
  const tools = [
    ...createDefaultTools().filter(tool => tool.definition.function.name !== "run_command"),
    fakeToolFor("run_command", "execute", () => { commandExecuted = true; }, { command: { type: "string" } })
  ];
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "write_file", arguments: JSON.stringify({ path: ".env", content: "SECRET=1" }) },
      { id: "c2", name: "run_command", arguments: JSON.stringify({ command: "rm -rf ." }) }
    ]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools,
    traceEnabled: true,
    quality: {
      enabled: true,
      maxVerificationRetries: 0,
      forbiddenPaths: [".git", ".env"],
      allowedCommands: ["npm test"]
    }
  });
  await agent.run("do work", sessionId);

  await assert.rejects(fs.readFile(path.join(ws, ".env"), "utf8"), { code: "ENOENT" });
  assert.equal(commandExecuted, false);
  const toolMessages = provider.requests[1]!.messages.filter(m => m.role === "tool");
  assert.equal(toolMessages.length, 2);
  assert.match(toolMessages[0]!.content ?? "", /Blocked by side-effect policy:.*forbidden path/);
  assert.match(toolMessages[1]!.content ?? "", /Blocked by side-effect policy:.*not allowed by allowedCommands/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath(sessionId, "trace.jsonl"));
  const violations = events.filter(e => e.type === "policy.violation");
  assert.equal(violations.length, 2);
  assert.equal(violations[0]!.payload.kind, "path");
  assert.equal(violations[0]!.payload.tool, "write_file");
  assert.equal(violations[1]!.payload.kind, "command");
  assert.equal(violations[1]!.payload.tool, "run_command");
});

it("allows write within Agent policy in Agent.run", async () => {
  const ws = await tempWorkspace();
  const provider = new ScriptedProvider([
    toolCallResult([
      { id: "c1", name: "write_file", arguments: JSON.stringify({ path: "src/ok.ts", content: "export const ok = 1;\n" }) }
    ]),
    textResult("done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    tools: createDefaultTools(),
    quality: {
      enabled: true,
      maxVerificationRetries: 0,
      forbiddenPaths: [".git", ".env"],
      allowedPaths: ["src"]
    }
  });
  await agent.run("do work", "policy-allowed");
  assert.equal(await fs.readFile(path.join(ws, "src", "ok.ts"), "utf8"), "export const ok = 1;\n");
});

it("reads policy config defaults and env", () => {
  const ws = process.cwd();
  const keys = [
    "DEEPFORGE_QUALITY_FORBIDDEN_PATHS",
    "DEEPFORGE_QUALITY_ALLOWED_PATHS",
    "DEEPFORGE_QUALITY_ALLOWED_COMMANDS"
  ] as const;
  const prev = Object.fromEntries(keys.map(k => [k, process.env[k]]));
  try {
    for (const key of keys) delete process.env[key];
    const defaults = loadConfig(ws);
    assert.deepEqual(defaults.quality.forbiddenPaths, [".git", ".env"]);
    assert.equal(defaults.quality.allowedPaths, undefined);
    assert.equal(defaults.quality.allowedCommands, undefined);

    process.env.DEEPFORGE_QUALITY_FORBIDDEN_PATHS = JSON.stringify(["dist"]);
    process.env.DEEPFORGE_QUALITY_ALLOWED_PATHS = JSON.stringify(["src"]);
    process.env.DEEPFORGE_QUALITY_ALLOWED_COMMANDS = JSON.stringify(["npm test"]);
    const overridden = loadConfig(ws);
    assert.deepEqual(overridden.quality.forbiddenPaths, ["dist"]);
    assert.deepEqual(overridden.quality.allowedPaths, ["src"]);
    assert.deepEqual(overridden.quality.allowedCommands, ["npm test"]);

    process.env.DEEPFORGE_QUALITY_FORBIDDEN_PATHS = "not-json";
    assert.throws(() => loadConfig(ws), /DEEPFORGE_QUALITY_FORBIDDEN_PATHS must be valid JSON/);
    process.env.DEEPFORGE_QUALITY_FORBIDDEN_PATHS = JSON.stringify([1]);
    assert.throws(() => loadConfig(ws), /must be a JSON array of strings/);
  } finally {
    for (const key of keys) {
      if (prev[key] === undefined) delete process.env[key];
      else process.env[key] = prev[key];
    }
  }
});

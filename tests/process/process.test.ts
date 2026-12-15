import test from "node:test";
import assert from "node:assert/strict";
import { spawn, type ChildProcess } from "node:child_process";
import fs from "node:fs";
import http from "node:http";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { spawnDeepforge } from "../../src/sdk.js";

/**
 * Stage 2 integration tests: real child processes, real session locks,
 * real (mocked-HTTP) provider. No mocks of the process boundary.
 *
 * The mock server emulates DeepSeek /chat/completions:
 *  - request without tool results -> assistant tool_call list_files
 *  - request containing a tool result -> final text "done"
 */

const REPO_ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const CLI = path.join(REPO_ROOT, "src", "cli.ts");

interface MockState { delayMs: number; requests: number }

function startMockServer(): Promise<{ url: string; state: MockState; close(): Promise<void> }> {
  const state: MockState = { delayMs: 0, requests: 0 };
  const server = http.createServer((req, res) => {
    if (req.method !== "POST" || !req.url?.endsWith("/chat/completions")) {
      res.writeHead(404).end("not found");
      return;
    }
    let body = "";
    req.on("data", c => { body += c; });
    req.on("end", () => {
      state.requests++;
      const parsed = JSON.parse(body) as { messages?: { role: string }[] };
      const hasToolResult = (parsed.messages ?? []).some(m => m.role === "tool");
      const respond = () => {
        const payload = hasToolResult
          ? {
              id: "chatcmpl-mock", model: "mock-model",
              choices: [{ index: 0, finish_reason: "stop", message: { role: "assistant", content: "done" } }],
              usage: { prompt_tokens: 20, completion_tokens: 5 }
            }
          : {
              id: "chatcmpl-mock", model: "mock-model",
              choices: [{
                index: 0, finish_reason: "tool_calls",
                message: {
                  role: "assistant", content: null,
                  tool_calls: [{ id: "call_1", type: "function", function: { name: "list_files", arguments: "{}" } }]
                }
              }],
              usage: { prompt_tokens: 20, completion_tokens: 5 }
            };
        res.writeHead(200, { "Content-Type": "application/json" }).end(JSON.stringify(payload));
      };
      if (state.delayMs > 0) setTimeout(respond, state.delayMs);
      else respond();
    });
  });
  return new Promise(resolve => {
    server.listen(0, "127.0.0.1", () => {
      const addr = server.address();
      const port = typeof addr === "object" && addr ? addr.port : 0;
      resolve({
        url: `http://127.0.0.1:${port}`,
        state,
        close: () => new Promise<void>(r => server.close(() => r()))
      });
    });
  });
}

function tempWorkspace(): string {
  return fs.mkdtempSync(path.join(os.tmpdir(), "deepforge-it-"));
}

function childEnv(mockUrl: string, ws: string, extra: Record<string, string> = {}): Record<string, string> {
  return {
    ...process.env as Record<string, string>,
    DEEPSEEK_API_KEY: "test-key-not-real",
    DEEPSEEK_BASE_URL: mockUrl,
    DEEPSEEK_MODEL: "mock-model",
    DEEPFORGE_WORKSPACE: ws,
    DEEPFORGE_MAX_TURNS: "6",
    DEEPFORGE_YES: "1",
    DEEPFORGE_PERMISSION_READ: "allow",
    DEEPFORGE_PERMISSION_WRITE: "allow",
    DEEPFORGE_PERMISSION_EXECUTE: "allow",
    DEEPFORGE_PERMISSION_DESTRUCTIVE: "deny",
    DEEPFORGE_PERMISSION_NETWORK: "deny",
    ...extra
  };
}

function spawnCli(args: string[], env: Record<string, string>): ChildProcess {
  // cwd = repo root so `--import tsx` resolves; workspace is set via env.
  return spawn(process.execPath, ["--import", "tsx", CLI, ...args], {
    cwd: REPO_ROOT,
    env,
    stdio: ["ignore", "pipe", "pipe"],
    windowsHide: true
  });
}

function waitExit(child: ChildProcess, timeoutMs = 60_000): Promise<{ code: number | null; signal: string | null }> {
  return new Promise((resolve, reject) => {
    const timer = setTimeout(() => reject(new Error(`child did not exit in ${timeoutMs}ms`)), timeoutMs);
    child.once("exit", (code, signal) => { clearTimeout(timer); resolve({ code, signal }); });
    child.once("error", err => { clearTimeout(timer); reject(err); });
  });
}

function sessionFile(ws: string, id: string): string {
  return path.join(ws, ".deepforge", "sessions", `${id}.jsonl`);
}
function lockFile(ws: string, id: string): string {
  return path.join(ws, ".deepforge", "sessions", `${id}.lock`);
}
function sleep(ms: number): Promise<void> {
  return new Promise(r => setTimeout(r, ms));
}

test("two parallel sessions in different workspaces are fully isolated", async () => {
  const mock = await startMockServer();
  try {
    const wsA = tempWorkspace();
    const wsB = tempWorkspace();
    const idA = "it-par-a";
    const idB = "it-par-b";

    const a = spawnCli(["run", "task A", "--session", idA], childEnv(mock.url, wsA));
    const b = spawnCli(["run", "task B", "--session", idB], childEnv(mock.url, wsB));
    const [ra, rb] = await Promise.all([waitExit(a), waitExit(b)]);

    assert.equal(ra.code, 0, `session A exit: ${ra.code}`);
    assert.equal(rb.code, 0, `session B exit: ${rb.code}`);
    assert.ok(fs.existsSync(sessionFile(wsA, idA)), "session A jsonl missing");
    assert.ok(fs.existsSync(sessionFile(wsB, idB)), "session B jsonl missing");
    assert.ok(!fs.existsSync(path.join(wsA, ".deepforge", "sessions", `${idB}.jsonl`)), "cross-workspace leak");
    // Locks released on clean exit.
    assert.ok(!fs.existsSync(lockFile(wsA, idA)));
    assert.ok(!fs.existsSync(lockFile(wsB, idB)));
  } finally {
    await mock.close();
  }
});

test("second process on the same session id is rejected with exit code 3", async () => {
  const mock = await startMockServer();
  try {
    const ws = tempWorkspace();
    const id = "it-lock";
    mock.state.delayMs = 2500; // keep first run in-flight so lock is held

    const first = spawnCli(["run", "hold the lock", "--session", id], childEnv(mock.url, ws));
    // Wait until the first process actually holds the lock.
    const lockPath = lockFile(ws, id);
    for (let i = 0; i < 100 && !fs.existsSync(lockPath); i++) await sleep(100);
    assert.ok(fs.existsSync(lockPath), "first process never acquired the lock");

    const second = spawnCli(["run", "should fail", "--session", id], childEnv(mock.url, ws));
    const secondExit = await waitExit(second, 30_000);
    assert.equal(secondExit.code, 3, `expected lock_conflict exit 3, got ${secondExit.code}`);

    const firstExit = await waitExit(first, 30_000);
    assert.equal(firstExit.code, 0);
    assert.ok(!fs.existsSync(lockPath), "lock not released after clean exit");
  } finally {
    await mock.close();
  }
});

test("crash mid-run leaves recoverable state; resume completes", async () => {
  const mock = await startMockServer();
  try {
    const ws = tempWorkspace();
    const id = "it-crash";
    mock.state.delayMs = 30_000; // first request hangs -> we kill mid-flight

    const victim = spawnCli(["run", "crash me", "--session", id], childEnv(mock.url, ws));
    const lockPath = lockFile(ws, id);
    for (let i = 0; i < 100 && !fs.existsSync(lockPath); i++) await sleep(100);
    assert.ok(fs.existsSync(lockPath));
    victim.kill("SIGKILL");
    await waitExit(victim, 10_000);

    // Stale lock from dead pid: grace is 2s, then a new process may recover.
    await sleep(2500);
    mock.state.delayMs = 0;

    const resume = spawnCli(["resume", id], childEnv(mock.url, ws));
    const exit = await waitExit(resume, 60_000);
    assert.equal(exit.code, 0, `resume exit: ${exit.code}`);
    assert.ok(fs.existsSync(sessionFile(ws, id)));
    assert.ok(!fs.existsSync(lockPath), "lock not released after resume");
  } finally {
    await mock.close();
  }
});

test("stop() terminates the process and the session stays resumable", async () => {
  const mock = await startMockServer();
  try {
    const ws = tempWorkspace();
    const id = "it-stop";
    const eventLog = path.join(ws, "events.jsonl");
    mock.state.delayMs = 30_000;

    const proc = spawnDeepforge({
      task: "stop me",
      sessionId: id,
      cwd: REPO_ROOT,
      env: childEnv(mock.url, ws, { DEEPFORGE_EVENT_LOG: eventLog })
    });
    assert.ok(proc.pid);

    // Wait until the agent actually started (event log written).
    let started = false;
    for (let i = 0; i < 100 && !started; i++) {
      started = fs.existsSync(eventLog) && fs.readFileSync(eventLog, "utf8").includes("session_started");
      if (!started) await sleep(100);
    }
    assert.ok(started, "session_started event never appeared");

    const exit = await proc.stop(15_000);
    assert.ok(exit.code !== 0 || exit.signal !== null, "stop() did not terminate the process");

    // Session state must be preserved enough to resume.
    mock.state.delayMs = 0;
    await sleep(2500); // dead-pid lock grace on forced-kill paths
    const resume = spawnCli(["resume", id], childEnv(mock.url, ws));
    const r = await waitExit(resume, 60_000);
    assert.equal(r.code, 0, `resume after stop exit: ${r.code}`);
  } finally {
    await mock.close();
  }
});

test("event log emits the JSONL lifecycle protocol", async () => {
  const mock = await startMockServer();
  try {
    const ws = tempWorkspace();
    const id = "it-events";
    const eventLog = path.join(ws, "events.jsonl");

    const proc = spawnDeepforge({
      task: "emit events",
      sessionId: id,
      cwd: REPO_ROOT,
      env: childEnv(mock.url, ws, { DEEPFORGE_EVENT_LOG: eventLog })
    });
    const exit = await proc.wait();
    assert.equal(exit.code, 0, `exit: ${exit.code}`);

    const lines = fs.readFileSync(eventLog, "utf8").trim().split("\n").map(l => JSON.parse(l));
    const types = lines.map(l => l.type);
    for (const expected of ["session_started", "task_started", "tool_activity", "task_completed", "session_finished"]) {
      assert.ok(types.includes(expected), `missing event ${expected} in ${types.join(",")}`);
    }
    assert.ok(lines.every(l => l.v === 1 && l.session === id), "event envelope malformed");
  } finally {
    await mock.close();
  }
});

test("headless env mode: bare process + DEEPFORGE_TASK runs without CLI args", async () => {
  const mock = await startMockServer();
  try {
    const ws = tempWorkspace();
    const id = "it-headless";
    // No CLI arguments at all: stdin is ignored (non-TTY), DEEPFORGE_TASK is
    // set — the process must behave as `deepforge run`.
    const proc = spawnCli([], childEnv(mock.url, ws, {
      DEEPFORGE_TASK: "headless task",
      DEEPFORGE_SESSION_ID: id,
      DEEPFORGE_COMMAND: "run"
    }));
    const exit = await waitExit(proc, 60_000);
    assert.equal(exit.code, 0, `headless exit: ${exit.code}`);
    assert.ok(fs.existsSync(sessionFile(ws, id)));
  } finally {
    await mock.close();
  }
});

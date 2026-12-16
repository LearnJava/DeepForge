# DeepForge Process Control Contract

How to run, control and recover a DeepForge agent session as a **child
process**. Designed for AgentForge and any other process supervisor.

DeepForge remains a standalone CLI: **one process = one agent session = one
workspace**. There is no server, no daemon, no shared session bus.

---

## 1. Launching

Two equivalent ways:

### a) Node.js SDK (recommended)

```ts
import { spawnDeepforge } from "deepforge/sdk"; // or ./src/sdk.js

const proc = spawnDeepforge({
  task: "fix the failing test in src/foo.ts",
  sessionId: "my-session-1",          // optional; a new id is used if omitted
  command: "run",                     // or "resume" (requires sessionId)
  cwd: "/path/to/project",            // project root (where .env / .deepforge live)
  env: {
    DEEPSEEK_API_KEY: process.env.DEEPSEEK_API_KEY!, // secrets via env only
    DEEPFORGE_PERMISSION_WRITE: "allow",
    DEEPFORGE_BUDGET_TOKENS: "200000"
  }
});

proc.stdout!.on("data", d => process.stdout.write(d));
proc.stderr!.on("data", d => process.stderr.write(d));
const { code } = await proc.wait();
```

### b) Raw spawn (any language)

```bash
node dist/cli.js run "fix the failing test" --session my-session-1
# or fully env-driven, no positional args needed:
DEEPFORGE_TASK="fix the failing test" DEEPFORGE_SESSION_ID=my-session-1 \
  node dist/cli.js
```

Use `child_process.spawn` (not `exec`), `stdio: ["ignore","pipe","pipe"]`,
no shell. Secrets go through `env`, never through argv — argv is visible in
process listings.

---

## 2. Environment variables

Configuration precedence: `.deepforge/config.json` < environment < CLI flags.

| Variable | Meaning |
|---|---|
| `DEEPSEEK_API_KEY` | API key (secret — env only, never argv) |
| `DEEPSEEK_BASE_URL` | API endpoint (default `https://api.deepseek.com`) |
| `DEEPSEEK_MODEL` | Model name (required for run) |
| `DEEPFORGE_WORKSPACE` | Workspace root (default `.`) |
| `DEEPFORGE_TASK` | Task text for headless/env-driven runs |
| `DEEPFORGE_SESSION_ID` | Session id to use/continue |
| `DEEPFORGE_COMMAND` | `run` (default) or `resume` |
| `DEEPFORGE_YES` | `1`/`true` → auto-approve all permission asks |
| `DEEPFORGE_EVENT_LOG` | Path to JSONL event log (opt-in, see §5) |
| `DEEPFORGE_BUDGET_TOKENS` | Max total tokens for the session |
| `DEEPFORGE_BUDGET_USD` | Max USD cost (needs price schedule) |
| `DEEPFORGE_PERMISSION_{READ,WRITE,EXECUTE,DESTRUCTIVE,NETWORK}` | `deny`/`ask`/`allow`/`session` |
| `DEEPFORGE_MAX_TURNS`, `DEEPFORGE_MAX_TOOL_CALLS_PER_TURN`, `DEEPFORGE_MAX_COMMAND_SECONDS`, … | Runtime limits (see `--help`) |

**Non-interactive safety:** when stdin is not a TTY, permission `ask`
automatically resolves to **deny** (a prompt can never block a spawned
process). Use `DEEPFORGE_YES=1` or explicit `=allow` policies for unattended
runs.

---

## 3. stdout / stderr / exit codes

- **stdout** — human-readable progress: banner, session id, tool activity,
  final `[status]` line and the agent's answer.
- **stderr** — errors, warnings, approval notices.
- Secrets are never printed.

| Exit code | Meaning |
|---|---|
| `0` | `completed` |
| `1` | `failed` (provider/tool error) |
| `2` | usage/config error (bad args, missing key/model) |
| `3` | `lock_conflict` — session already running in another process |
| `4` | `budget_exceeded` |
| `5` | `max_turns_reached` |
| `6` | `awaiting_approval` (reserved) |
| `130` | `cancelled` (128 + SIGINT; also used for aborts) |

---

## 4. Stop control

- POSIX: send `SIGINT` → DeepForge aborts the current request, persists state,
  releases the session lock, exits `130`.
- `SIGTERM` is also handled (same graceful path) on POSIX.
- Windows: `child.kill()` / `SIGTERM` terminates the process immediately
  (console-less children cannot receive SIGINT). Session events are appended
  per message, so state survives; the stale lock is recovered automatically
  after ~2 s (dead-PID grace).
- `proc.stop(graceMs)` implements the escalation: SIGINT/SIGTERM → wait →
  `SIGKILL` after `graceMs` (default 10 s).
- `proc.kill()` is immediate `SIGKILL` — use only as last resort.

---

## 5. Structured event log (opt-in)

Set `DEEPFORGE_EVENT_LOG=/path/to/events.jsonl` to get one JSON object per
line (schema version `v:1`):

```json
{"v":1,"ts":"...","session":"...","type":"session_started","pid":1234,"model":"...","workspace":"..."}
{"v":1,"ts":"...","session":"...","type":"task_started","task":"...","resume":false}
{"v":1,"ts":"...","session":"...","type":"tool_activity","turn":0,"name":"list_files"}
{"v":1,"ts":"...","session":"...","type":"approval_required","tool":"write_file","category":"write"}
{"v":1,"ts":"...","session":"...","type":"task_completed","turns":3,"toolCalls":2}
{"v":1,"ts":"...","session":"...","type":"session_finished","status":"completed"}
```

`task_<status>` mirrors the agent status (`task_failed`, `task_cancelled`,
`task_budget_exceeded`, `task_max_turns_reached`). The log is append-only and
best-effort — it never breaks the run.

---

## 6. Crash recovery

- Session history is an append-only JSONL event log; every message is
  persisted before the next provider request.
- Runtime state (budgets, repeat counters) lives in `.state.json`, written
  atomically.
- The session lock is a file with PID + ownership token. If the owner dies,
  the lock becomes stale after a 2 s dead-PID grace and is reclaimed safely
  (atomic rename + O_EXCL re-create; live locks are never removed by age).
- Recovery: spawn again with the same `sessionId` and `command: "resume"`
  (or just `run` — history is auto-detected). Dangling `tool_calls` are
  stripped on resume, budgets and repeat counters are restored.

---

## 7. Guarantees and limitations

**Guarantees**
- One process owns one session; double-run is rejected with exit 3.
- Parallel sessions in different workspaces are fully isolated (separate
  state, budgets, permissions, locks).
- Ctrl+C / SIGINT / SIGTERM preserve already-written session events.
- No secrets in argv, stdout, stderr, or the event log.

**Limitations**
- Budgets are enforced per session process; there is no cross-session global
  budget.
- On Windows, graceful stop is not possible for console-less children —
  `stop()` escalates to immediate termination after `graceMs`.
- `ask` permissions require a TTY or `DEEPFORGE_YES`/explicit policies.
- PID-reuse edge case: a stale lock whose dead PID was recycled by an
  unrelated process is treated as held (fail-safe direction: no double run).

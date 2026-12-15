# DeepForge — Implementation Master Plan

Executable plan for bringing DeepForge from working prototype to a reliable,
universal, cost-efficient coding agent. Architecture decisions are fixed;
this document tracks what is done, in progress, and pending.

**Architecture:** process-per-session. One Node.js process = one agent
session = one workspace = own AbortController, budget, permissions.
No shared server, no server-per-session.

**Working rules:**
- Study existing code before changing; don't rewrite working components
  without proven need; keep CLI/session-format compatibility.
- No new dependencies when Node.js stdlib suffices; no abstractions for
  their own sake; no duplicated functionality.
- Windows + Linux compatibility for all file/process operations.
- Typecheck passing is not proof of working code — every feature needs tests.
- Fix only confirmed problems; report incompatibilities instead of silently
  changing public interfaces.
- Report after every stage: files created/changed/deleted, test results,
  typecheck/build results, errors found, remaining issues, tokens spent,
  commit hash. Don't start the next stage until the current one passes.

---

## Stage 0 — Audit & state capture ✅ DONE (`5a88aee`)

- Git/package/deps review; full source read; spec mapping.
- `npm install`, `typecheck`, `build`, `test` baseline.
- Output: `docs/IMPLEMENTATION_STATUS.md`.

## Stage 1 — Reliable agent runtime ✅ DONE (`24205ae`)

- Agent loop correctness: tool_call↔tool_result pairing, malformed args,
  unknown tools, multi-call turns, maxTurns, maxToolCallsPerTurn.
- Persistent per-session repeat detection (`.state.json`, atomic writes);
  result-aware: identical call + identical result counts, changed result
  resets; survives restart/resume.
- Provider reliability: timeout, AbortSignal, bounded retry (429/5xx/
  network), malformed JSON, missing fields, reasoning_content round-trip.
- Session persistence: versioned JSONL events, corrupt-line tolerance,
  usage/state/meta events, atomic snapshots.
- Budget accounting: tokens/requests/USD via price schedules, checked
  before every model request, totals persisted.
- Tests: mock provider; no paid API in unit tests.

## Stage 1.5 — Validation & hardening ✅ DONE (`4d7039b`)

- Docs synced (STATUS/ROADMAP/README/.env.example).
- Live DeepSeek smoke test: tool round-trip, run_command, resume,
  cache-hit + reasoning tokens verified.
- Hardening fix: corrupt `.state.json` fails safe (no silent budget reset).
- Extra tests: corrupt state, cross-resume budget/repeat persistence,
  lock release, final-state save.

## Stage 2 — Process-per-session ✅ DONE (branch stage/2-process-per-session)

- Session lock hardened: PID liveness (EPERM=alive), dead-PID 2s grace,
  corrupt-lock 10min stale, ownership token + identity-checked release,
  atomic rename-based stale recovery (no double ownership).
- Headless env contract: DEEPFORGE_TASK/SESSION_ID/COMMAND/YES/EVENT_LOG;
  non-TTY `ask` auto-denies; stable exit codes 0/1/2/3/4/5/130.
- `src/sdk.ts` spawnDeepforge() for AgentForge: env-based params, piped
  stdout/stderr, wait(), stop() (SIGINT→SIGTERM→SIGKILL escalation).
- Opt-in JSONL event log (DEEPFORGE_EVENT_LOG, v:1) via agent onEvent hook.
- docs/PROCESS_CONTROL.md — full contract + Node example.
- Integration tests: 6 real-process tests (parallel isolation, lock
  conflict exit 3, crash→resume, stop→resume, event log, headless env).
- `run`/`resume` isolation verified across ID/history/permissions/budget/
  config/state (two workspaces, two processes — integration test).
- Checks done on Windows; Linux CI pending (see Stage 2 report).

## Stage 3 — Context Engine ⬜

`src/context/`: workspace-scanner, ignore-rules (.gitignore +
.deepforgeignore), repository-map, context-builder (L0–L5),
context-budgeter, context-sources.

- Recursive scan with language/file-type detection; exclude
  node_modules/dist/target/build/.git; never index .env/keys/binaries/
  huge generated files; depth/count/size/time limits.
- Compact repo map: tree, modules, configs, entry points, deps, tests,
  docs — token-budgeted, not a full file list.
- Incremental updates via content hashes (not mtime alone).
- Layered context with priority budget; never cut mid-block/tool-result.

## Stage 4 — Compaction & Memory Engine ⬜

`src/context/compactor.ts`, `src/memory/`.

- Structured compaction snapshot: goal, criteria, constraints, decisions,
  inspected/changed files, tool/test results, errors, failed attempts,
  open questions, next actions. Original transcript preserved.
- Trigger on message count/context volume/tool calls/context-limit
  proximity/long outputs — not after every message; skip if useless.
- Memory records: id/type/content/source/date/workspace/related files/
  hashes/confidence/expiry. Assumptions ≠ confirmed facts.
- Retrieval: topic → relevant entries → freshness check → top-k brief
  with sources. Never load all memory.
- Error memory: record error + triggering action + conditions + fix;
  check before repeating similar actions (don't hard-block if conditions
  changed).

## Stage 5 — Multi-level Cache Engine ⬜

`src/cache/`: cache-store, cache-key, cache-policy, cache-invalidation,
file-cache, tool-cache, context-cache.

- Entries: key, result, created-at, tool version, deps, content hashes,
  workspace fingerprint, TTL, type.
- File cache: content + metadata + hash; verify freshness before reuse.
- Tool cache: read-only only (list_files, read_file, search_text,
  static analysis). Never cache writes/commands/network/side effects.
- Invalidation on file change — surgical, not whole-project flush;
  unknown deps ⇒ treat as stale.
- Metrics: hits/misses/invalidate/stale/reused-bytes/saved-calls/time.
  Local cache hit ≠ provider prompt-cache hit — never conflate.

## Stage 6 — Tool & Project Intelligence ⬜

`src/tools/tool-intelligence.ts`; analyzers in `src/project/` (name TBD).

- Pre-call checks: result already in context? session cache? project
  cache? inputs changed? cheaper tool available?
- Dedup identical read-only calls; never auto-repeat side effects.
- Tool selection: narrowest/cheapest/sufficient.
- Analyzer pipeline: file index → language detection → (tree-sitter if
  justified) → symbol index → dependency graph → LSP adapters.
  Rust Analyzer first, architecture language-agnostic
  (TS/Go/Python/Java/C later).
- LSP client only after base infra: initialize/shutdown/didOpen/didChange/
  definition/references/documentSymbol/workspaceSymbol/diagnostics;
  reuse one server process per workspace when safe. LSP servers are
  analysis helpers, not agent sessions.

## Stage 7 — Quality Engine, Security, Optimization ⬜

`src/quality/`: diff-inspector, test-runner, completion-verifier.

- After changes: git diff → changed files → related tests → targeted
  then broader checks → exit codes → evidence → report.
- Model may not claim tests pass without real tool output.
- Security pass: traversal, symlink, .env/key leaks, dangerous commands,
  permission escalation, untrusted file content, store corruption,
  concurrent writes. No weakening policies for test convenience.
- Benchmark: fixed task suite, pinned repo/commit/model/params/limits;
  measure success, tokens (in/out/cached/reasoning), cost, requests,
  tool calls, repeats, latency, regressions. Compare DeepForge vs
  Pi/OpenCode/Aider only under equal conditions.
- Token optimization only where measurements show real loss: stable
  prefixes, tool output sizes, compaction, provider cache usage.

---

## Status legend

✅ done & verified · 🟡 partial · ❌ not started · ❓ implemented but
unverified live. Live matrix: `docs/IMPLEMENTATION_STATUS.md`.

## Non-goals (current phase)

SQLite, Memory/Cache/LSP/MCP subsystems before their stages, multi-agent
orchestration, GUI/dashboard, autonomous git commit/push, vector DB.

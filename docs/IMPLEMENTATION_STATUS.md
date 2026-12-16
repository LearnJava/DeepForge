# DeepForge — Implementation Status

Фактическое состояние: **Stage 2 (process-per-session) завершён**;
**phase 0.3 (benchmark harness) реализован** на ветке `feat/bench-harness`.
Tag `v0.2.0-stage2` (merge `97863c2`, PR #1). **76 automated tests pass.**
Актуальный план этапов: `docs/IMPLEMENTATION_PLAN.md` (single source of truth).
Legend: ✅ implemented · 🟡 partial · ❌ missing

## Verified state

- `npm install` ✅ · `npm run typecheck` (src + tests) ✅ · `npm run build` ✅
- `npm test` → **76/76 passing** (node:test via `tsx --test tests/`)
- Live DeepSeek smoke test ✅ (tool round-trip, resume, cache hits, reasoning tokens)
- Real-process integration tests ✅ (parallel sessions, lock conflict → exit 3,
  crash→resume, stop→resume, JSONL event log, headless env mode)

## Module matrix

| Module | Status | Notes |
|---|---|---|
| `src/cli.ts` | ✅ | run/resume/sessions/session show\|export/usage/cost/doctor/init + REPL; headless env mode; exit codes 0/1/2/3/4/5/130 |
| `src/config.ts` | ✅ | zod env schema + `.deepforge/config.json`, file < env |
| `src/runtime/agent.ts` | ✅ | agent loop, budgets, loop detection, history limit, onEvent hook |
| `src/runtime/permissions.ts` | ✅ | categories + deny/ask/allow/session |
| `src/runtime/session-lock.ts` | ✅ | PID liveness, ownership token, atomic stale recovery |
| `src/runtime/event-log.ts` | ✅ | opt-in JSONL event log (`DEEPFORGE_EVENT_LOG`, v:1) |
| `src/sdk.ts` | ✅ | `spawnDeepforge()` — process contract for supervisors |
| `src/storage/session-store.ts` | ✅ | JSONL transcript, `.state.json`, usage, snapshots |
| `src/tools/index.ts` + tools/* | ✅ | 8 tools, schema validation, path/symlink protection |
| `src/provider/deepseek.ts` | ✅ | retry/backoff, timeout, abort, reasoning_content |
| `src/usage/*` | ✅ | usage normalization, price schedules, cost ledger |
| `src/benchmark/*` + `scripts/benchmark.ts` | ✅ | task schema, isolated workspace prep, acceptance checks, mechanical metrics, JSON+MD reports, kill-resume watcher; `npm run benchmark` |

## Tests

✅ **76 tests**: provider, agent, loop detection, hardening, permissions,
session-store+lock, tools, usage/budget + 6 real-process integration tests
(`tests/process/process.test.ts`) + 9 benchmark harness tests
(`tests/benchmark.test.ts`, mock provider, no API key).

## Stage 3–7 (not started)

| Area | Status |
|---|---|
| `src/observability`, `src/context`, `src/task` (Stage 3) | ❌ not started |
| `src/quality` (Stage 4) | ❌ not started |
| `src/progress` (Stage 5) | ❌ not started |
| `src/intelligence`, LSP (Stage 6) | ❌ not started |
| `src/memory`, project cache (Stage 7) | ❌ not started |
| Benchmark harness (phase 0.3) | ✅ harness done — live baseline runs are phase 0.4 |
| Benchmark acceptance run (phase 0.5, `scripts/acceptance.ts`) | ❌ not started |

## Known issues

1. `run_command` risk classification is heuristic — unusual destructive
   commands may be missed (still gated by execute/destructive ask policies).
2. Session lock is advisory (lockfile); a process ignoring it could still
   write — JSONL appends are atomic per line but interleaving is possible.
3. Price schedules: none shipped by default → cost shows "unavailable" until
   user supplies `DEEPFORGE_PRICE_SCHEDULE` JSON.
4. Legacy sessions (pre-meta events) show `status=?` in `sessions` — cosmetic.
5. Live smoke covered read/run_command/resume; write_file/apply_patch
   approval UX verified only via unit tests, not live.
6. Compaction is a deterministic safety truncation, not structured
   compaction (Stage 3.8).
7. `enforceHistoryLimit` has a silent `chosen<0` branch without a marker.
8. `mutatingToolUsed` is not persisted in RuntimeState (verification snapshot
   may be skipped after resume).
9. Missing provider `usage` is treated as `0` via `usage ?? 0` — token budget
   can be under-counted (fail-open).
10. `maxRequests` budget exists in `Budget` type but is not configurable via env.
11. USD budget without a price schedule is an illusion of protection — cost
    is "unavailable", only token/request limits actually protect.
12. Benchmark runner sets a fallback `DEEPFORGE_BUDGET_TOKENS=999999999`
    neutralizer when a task JSON lacks `maxTokens` (all current tasks set it,
    so the stub is unused); cleanup together with the `BUDGET_REQUESTS`
    channel in stage 3.2.

Fixed during 0.4 (not a known issue): clone-URL host duplication in
`prepareWorkspace()` — resolved via exported `resolveCloneUrl()` +
fixture-by-path check (`5b48e75`, regression tests `04c5d7e`).

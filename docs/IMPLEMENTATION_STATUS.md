# DeepForge — Implementation Status

Audit date: 2026-12-15 (updated after Stage 1.5, commit pending).
Branches: `master` = `dev/stabilization`.
Legend: ✅ implemented · 🟡 partial · ❌ missing · ❓ untested in production

## Verified state (Stage 1.5)

- `npm install` ✅ · `npm run typecheck` (src + tests) ✅ · `npm run build` ✅
- `npm test` → **61/61 passing** (tests/ via tsx --test)
- **Live DeepSeek smoke test ✅** (2026-12-15, model `deepseek-flash`):
  tool-call round-trip, multi-tool turns, `run_command`, resume of a live
  session, provider-reported cache hits (77.4%) and reasoning tokens recorded.
  No API keys in logs.

## Feature matrix vs SPECIFICATION.md / Master Plan

### Provider (src/provider/deepseek.ts)
| Feature | Status |
|---|---|
| OpenAI-compatible chat completions | ✅ |
| Message serialization (tool_calls, tool_call_id) | ✅ |
| reasoning_content round-trip | ✅ verified live (thinking mode, no 400) |
| Retry w/ exponential backoff (429/5xx/network) | ✅ (max 3, jitter) |
| Timeout + AbortSignal + Ctrl+C | ✅ |
| Malformed JSON / empty response / unexpected finish_reason | ✅ |
| Raw usage preservation | ✅ |
| Streaming | ❌ |

### Agent runtime (src/runtime/agent.ts)
| Feature | Status |
|---|---|
| Turn loop, tool dispatch, pairing assistant↔tool | ✅ |
| maxTurns / maxToolCallsPerTurn | ✅ |
| Loop detection (identical call × N, result-aware, persisted) | ✅ survives resume/restart (tested) |
| Budget check before request (tokens/requests/USD via price schedule) | ✅ persisted totals; corrupt state fails safe |
| Statuses: completed/failed/cancelled/budget_exceeded/max_turns_reached | ✅ |
| Resume with dangling tool-call cleanup | ✅ |
| Post-change git verification snapshot | 🟡 minimal (git status/diff --stat appended to answer) |
| Compaction trigger | ❌ |

### Tools (src/tools/)
| Tool | Status |
|---|---|
| list_files (recursive, depth, ignore) | ✅ |
| read_file (offset/limit, binary guard, size cap) | ✅ |
| search_text (regex, context lines, limits) | ✅ |
| git_status / git_diff | ✅ |
| write_file (preview, approval, backup) | ✅ |
| apply_patch (old_text→new_text edits, replace_all) | ✅ |
| run_command (shell, timeout, output cap, risk classify) | ✅ |
| JSON Schema arg validation | ✅ (subset validator) |
| Path traversal / symlink escape protection | ✅ (realpath ancestor check) |
| .env / secrets read guard | ✅ read_file/search_text refuse sensitive paths (tested) |

### Permissions (src/runtime/permissions.ts)
| Feature | Status |
|---|---|
| Central gate, categories read/write/execute/destructive/network | ✅ |
| Policies deny/ask/allow/session per category + per tool | ✅ |
| Approval UX allow/session/deny | ✅ |
| --yes / /yes auto-approve | ✅ |

### Storage (src/storage/session-store.ts)
| Feature | Status |
|---|---|
| JSONL append, versioned events | ✅ |
| Corrupt-line tolerance | ✅ |
| Session meta/state/usage events | ✅ |
| export / show / list | ✅ |
| Atomic snapshots, write lock, concurrent-write protection | ✅ lockfile + stale-PID; snapshots atomic; corrupt runtime state → safe stop |
| Migration framework | ❌ |

### Usage & cost (src/usage/)
| Feature | Status |
|---|---|
| Usage normalization (prompt/completion/cached/reasoning) | ✅ |
| Raw usage kept | ✅ |
| Price schedules from JSON file | ✅ |
| cost/usage CLI (all/--session/--today) | ✅ |
| USD budget enforcement via real cost | 🟡 tokens/requests only |

### CLI / REPL (src/cli.ts, src/repl.ts)
| Feature | Status |
|---|---|
| run / resume / sessions / session show|export / usage / cost / doctor / init | ✅ |
| Interactive REPL + slash commands | ✅ |
| .deepforge/config.json precedence | ✅ |
| Process-per-session lock | ✅ acquireSessionLock on run/resume (unit-tested; two-process race verified by lock semantics) |

### Context engine / memory / cache / quality / intelligence
| Feature | Status |
|---|---|
| src/context/* (scanner, repo map, budgeter, compactor) | ❌ Stage 3–4 |
| src/memory/* | ❌ Stage 4 |
| src/cache/* | ❌ Stage 5 |
| src/quality/* (diff-inspector, test-runner, verifier) | ❌ Stage 7.1 |
| src/tools/tool-intelligence.ts | ❌ Stage 6 |
| LSP / project analyzers | ❌ Stage 6.5 |
| Benchmark harness | ❌ Stage 7.3 |

### Tests
| Feature | Status |
|---|---|
| tests/ directory | ✅ 67 tests: provider, agent, loop, store, tools, permissions, budget + 6 real-process integration tests (Stage 2) |

## Known issues carried into Stage 2+

1. ~~Loop counter resets per `Agent.run()`~~ — fixed: persisted runtime state.
2. ~~`read_file` can read `.env`~~ — fixed: sensitive-path deny.
3. `run_command` risk classification is heuristic — unusual destructive commands may be missed (still gated by `execute`/`destructive` ask policies).
4. Session lock is advisory (lockfile); a process ignoring it could still write — JSONL appends are atomic per line but interleaving is possible in theory. Stage 2: lock now has PID liveness, ownership token, atomic stale recovery; double-run rejected with exit 3.
5. Price schedules: none shipped by default → cost shows "unavailable" until user supplies `DEEPFORGE_PRICE_SCHEDULE` JSON.
6. Legacy sessions (pre-meta events) show `status=?` in `sessions` — cosmetic.
7. Live smoke covered read/run_command/resume; write_file/apply_patch approval UX verified only via unit tests, not live.
8. Compaction is a deterministic safety truncation, not the structured LLM compactor (Stage 4).

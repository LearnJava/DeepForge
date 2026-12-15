# DeepForge — Implementation Status

Audit date: 2026-12-15. Branch: `dev/stabilization` (= `master` @ 8f32fc3).
Legend: ✅ implemented · 🟡 partial · ❌ missing · ❓ untested in production

## Verified state

- `npm install` ✅ · `npm run typecheck` ✅ · `npm run build` ✅
- `npm test` → 0 tests (no `tests/` directory yet)
- Real DeepSeek smoke test: partially verified earlier (422 fixed; full tool-call
  round-trip not yet re-verified end-to-end after reasoning_content fix)

## Feature matrix vs SPECIFICATION.md / Master Plan

### Provider (src/provider/deepseek.ts)
| Feature | Status |
|---|---|
| OpenAI-compatible chat completions | ✅ |
| Message serialization (tool_calls, tool_call_id) | ✅ |
| reasoning_content round-trip | ✅ implemented, ❓ not verified against live API |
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
| Loop detection (identical call × N) | 🟡 in-memory per run only — resets on resume (Stage 1.2) |
| Budget check before request (tokens/requests) | 🟡 USD budget not wired to cost calc |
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
| .env / secrets read guard | ❌ (read_file can read .env — needs deny rule) |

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
| Atomic snapshots, write lock, concurrent-write protection | ❌ (Stage 1.4/2.3) |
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
| Process-per-session lock | ❌ (Stage 2) |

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
| tests/ directory | ❌ Stage 1.6 |

## Known issues carried into Stage 1+

1. Loop counter resets per `Agent.run()` — must persist per session (1.2).
2. `read_file`/`search_text` can read `.env` — needs sensitive-file deny (security).
3. `run_command` approval bypass risk: none found; classification is heuristic only.
4. Session store: no inter-process lock (Stage 2.3), no atomic snapshot.
5. `maxCostUsd` budget declared but not enforced against real cost (1.5).
6. Old sessions lack `session` meta events → `sessions` shows `status=?` for legacy files (cosmetic).

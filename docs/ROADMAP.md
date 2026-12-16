# Roadmap

## M0 — Foundation ✅
- [x] Repository structure and architecture baseline
- [x] TypeScript strict-mode setup
- [x] Environment/config loader (+ `.deepforge/config.json`)
- [x] OpenAI-compatible provider adapter (retry, abort, reasoning_content)
- [x] Session JSONL persistence (+ runtime state, lock, snapshots)
- [x] Usage and cost ledger (+ price schedules, budget enforcement)
- [x] Tool registry with centralized permission gate (8 tools)

## M1 — Reliable single-agent runtime ✅ (Stage 1 + 1.5)
- [x] Agent loop with tool-call round trips
- [x] Tool schema validation and robust malformed-call handling
- [x] Approval UI in terminal (allow/session/deny)
- [x] Cancellation, retry policy, turn and budget limits
- [x] Mock-provider integration tests (61 tests)
- [x] Interactive REPL with slash commands
- [x] Live DeepSeek smoke test verified
- [ ] Structured compaction (Stage 4)

## M1.5 — Process-per-session ✅ (Stage 2)
- [x] `run --session <id>`, `resume <id>`
- [x] Session lockfile: PID liveness, ownership token, atomic stale recovery, exit 3 on conflict
- [x] Independent budgets/permissions/history per session (verified by real-process tests)
- [x] Headless env contract + stable exit codes (docs/PROCESS_CONTROL.md)
- [x] `spawnDeepforge()` SDK for supervisors (AgentForge), stop/escalation, JSONL event log
- [x] Crash → resume and stop → resume verified with real child processes

## M2 — Safe editing
- [ ] Unified diff preview and patch application
- [ ] Atomic file writes and backup policy
- [ ] Shell allowlist and process-group termination
- [ ] Git diff and changed-file summary
- [ ] Task completion verifier

## M3 — Cost/context intelligence
- [ ] Provider-specific usage normalization
- [ ] Versioned price schedules
- [ ] Cache hit/miss dashboard in CLI
- [ ] Stable prompt-prefix tests
- [ ] Structured compaction
- [ ] Repository map and ignore rules

## M4 — Project intelligence
- [ ] Rust Analyzer LSP adapter
- [ ] Symbol/dependency map
- [ ] Test discovery
- [ ] Retrieval with evidence and token budget

## M5 — Multi-agent
- [ ] Planner/researcher/builder/reviewer/debugger
- [ ] Read-only parallel research
- [ ] Single-writer policy
- [ ] Git worktree isolation
- [ ] Adaptive model router

## M6 — Ecosystem
- [ ] MCP client
- [ ] Plugin API
- [ ] Alternative provider adapters
- [ ] Reproducible benchmark suite

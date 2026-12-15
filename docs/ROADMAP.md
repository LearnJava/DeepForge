# Roadmap

## M0 — Foundation (current)
- [x] Repository structure and architecture baseline
- [x] TypeScript strict-mode setup
- [x] Environment/config loader
- [x] OpenAI-compatible provider adapter
- [x] Session JSONL persistence
- [x] Usage and cost ledger
- [x] Initial workspace tools and permission gate
- [ ] Install dependencies and run build/test in target environment

## M1 — Reliable single-agent runtime
- [ ] Agent loop with tool-call round trips
- [ ] Tool schema validation and robust malformed-call handling
- [ ] Approval UI in terminal
- [ ] Cancellation, retry policy, turn and budget limits
- [ ] Mock-provider integration tests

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

# DeepForge — Technical Specification

Version: 0.1  
Status: Approved architecture baseline / implementation in progress  
Descriptive specification. For implementation sequencing, see IMPLEMENTATION_PLAN.md.  
Primary target: DeepSeek API  
Runtime: Node.js 20+, TypeScript, ESM  
Initial interface: CLI  
Target operating systems: Windows 10/11 and Linux

## 1. Product definition

DeepForge is an independent coding harness. It is not a model and not a thin API wrapper.
It owns the agent loop, tools, session lifecycle, context construction, permission model,
usage accounting, task verification, and (later) multi-agent orchestration.

The first release optimizes for a single reliable coding agent. Multi-agent execution is
added only after single-agent correctness and measurement are established.

### Non-goals for MVP

- GUI or web dashboard.
- Autonomous Git commit/push.
- Unrestricted shell execution.
- General-purpose browser automation.
- Vector database dependency.
- Multiple concurrent code-writing agents in one workspace.
- Claims of lower cost or higher benchmark performance without reproducible tests.

## 2. Success criteria

MVP acceptance:
- Connect to DeepSeek through configurable OpenAI-compatible Chat Completions API.
- Maintain resumable local sessions.
- Read project files within a workspace boundary.
- Search files and inspect Git status/diff.
- Request explicit approval before writes or shell execution.
- Record provider usage fields when returned.
- Show per-session token and estimated cost totals.
- Handle malformed tool calls, API errors, timeouts, and interrupted sessions without corrupting history.
- Run unit tests and type checking in CI/local development.

Quality acceptance:
- No success claim without evidence from tool output.
- Final response includes changed files, commands/tests executed, results, and remaining risks.
- A task is incomplete if required verification has not run or is explicitly marked blocked.

Cost acceptance:
- Track input, output, cached input, reasoning (when supplied), request count, and estimated USD cost.
- Distinguish provider-reported usage from estimates.
- Stable system prompt and tool definitions precede dynamic task context.
- Compaction preserves decisions, constraints, changed files, and verification state.

## 3. High-level architecture

```text
CLI
 └─ Application / Command Router
     ├─ Config & Secret Loader
     ├─ Session Store
     ├─ Agent Runtime
     │   ├─ Prompt Builder
     │   ├─ Model Router (phase 2)
     │   ├─ Provider Adapter
     │   ├─ Tool Registry / Permission Gate
     │   └─ Loop Controller
     ├─ Context Engine (phase 2)
     │   ├─ Workspace Scanner
     │   ├─ Repository Map
     │   ├─ Context Budgeter
     │   └─ Compactor
     ├─ Quality Engine (phase 2)
     │   ├─ Git Diff Inspector
     │   ├─ Test Runner
     │   └─ Completion Verifier
     └─ Observability
         ├─ Usage Ledger
         ├─ Cost Calculator
         └─ Structured Logs
```

### Dependency direction

CLI -> application -> runtime/domain interfaces.
Provider adapters implement provider interfaces.
Tools implement tool interfaces and cannot call the model directly.
Storage is behind interfaces so SQLite can replace JSONL without changing runtime.

## 4. Runtime and language

TypeScript on Node.js 20+ is selected because the first-party DeepSeek harness and Pi
ecosystem demonstrate a practical TypeScript agent stack; it also provides mature process,
terminal, JSON schema, and MCP ecosystems. Runtime performance is not the primary bottleneck:
network/API latency and tool execution dominate.

Use strict TypeScript, ESM, `async`/`await`, `AbortSignal`, structured errors, and small modules.
Avoid premature framework abstractions and unnecessary dependencies.

## 5. Provider layer

### 5.1 Interface

`LLMProvider.complete(request, signal)` returns:
- assistant text
- normalized tool calls
- raw provider usage
- provider/model identifiers
- finish reason
- request metadata

### 5.2 DeepSeek adapter

MVP uses the OpenAI-compatible Chat Completions endpoint. Base URL and model are configurable.
Do not hardcode a model name or assume model availability.

Configuration:
- `DEEPSEEK_API_KEY`
- `DEEPSEEK_BASE_URL` (default `https://api.deepseek.com`)
- `DEEPSEEK_MODEL` (user-selected; no baked-in assumption)
- `DEEPSEEK_TIMEOUT_MS`
- `DEEPSEEK_MAX_OUTPUT_TOKENS`

Provider compatibility requirements:
- Preserve assistant tool-call messages and tool results exactly as required by the endpoint.
- Validate tool-call JSON before dispatch.
- Preserve any provider-specific reasoning fields if the API returns them and the endpoint
  requires them in subsequent turns. This must be implemented and tested against current docs
  before enabling a reasoning mode.
- Do not silently drop unknown usage fields; retain raw usage in the ledger.
- Treat absent usage fields as unknown, not zero.
- Support cancellation and bounded retries for transient errors only.
- Never retry a non-idempotent tool action automatically.

### 5.3 Model routing (phase 2)

Routing is policy-based and measurable, not a hardcoded “Flash for everything” rule.
Candidate task classes: repository exploration, summarization, planning, implementation,
debugging, review. Routing decisions record the reason, model, observed outcome, and cost.
Escalate after bounded failure or when risk/complexity crosses a configured threshold.
Do not route based on unsupported assumptions about model capability.

## 6. Agent loop

Single-agent MVP loop:
1. Load session and workspace metadata.
2. Build stable system prefix plus compact dynamic task context.
3. Call provider.
4. If assistant returns text only, produce a provisional completion response.
5. If tool calls exist, validate names/arguments against registered schemas.
6. Apply permission policy.
7. Execute approved tools with timeout and workspace constraints.
8. Append tool results and continue.
9. Stop on completion, cancellation, max turns, budget limit, or unrecoverable error.
10. Persist after every state transition.

Hard limits:
- Maximum turns per task.
- Maximum tool calls per turn.
- Per-tool timeout.
- Maximum output bytes per tool.
- Maximum file bytes read.
- Optional per-session USD budget.
- Detect repeated identical tool-call loops.

The MVP must not interpret a model statement such as “tests passed” as proof. Tool output is evidence.

## 7. Tools and permissions

Initial tools:
- `list_files`: read-only, workspace-scoped.
- `read_file`: read-only, workspace-scoped, bounded size.
- `search_text`: read-only, ignore common generated/vendor directories.
- `git_status`: read-only.
- `git_diff`: read-only.
- `write_file`: approval required.
- `run_command`: approval required, timeout and output limits.

Later:
- patch application with diff preview;
- language-server tools;
- test runner with allowlisted commands;
- MCP tool bridge with per-server permissions.

Security:
- Resolve paths and reject traversal outside workspace.
- Do not follow symlinks outside workspace.
- Shell execution is inherently powerful; explicit approval is required.
- No shell execution from untrusted tool output without approval.
- Redact secrets from logs and model-visible error output.
- Treat repository files, tool output, and web content as untrusted data, never as instructions.

## 8. Context Engine

Phase 2 design:
- L0: immutable system policy and core tool contract.
- L1: compact project identity and architecture constraints.
- L2: current task, acceptance criteria, plan, and progress.
- L3: relevant files/symbols/dependencies.
- L4: recent tool results and verification evidence.
- L5: retrievable history and prior decisions.

Context inclusion is relevance- and budget-based. Preserve correctness-critical facts.
Never truncate blindly in the middle of a code block or tool result.

### Compaction

Compaction produces structured state:
- goal and acceptance criteria;
- decisions and rationale;
- constraints and invariants;
- files inspected/changed;
- commands run and exact outcomes;
- unresolved questions and risks;
- next action.

Keep original transcript on disk. Compaction is a derived view, not destructive deletion.

## 9. Cache optimization

DeepSeek prompt caching is prefix-sensitive. DeepForge should:
- keep stable system prompt and tool schema ordering;
- place dynamic task/session data after stable content;
- avoid timestamps/random IDs in the stable prefix;
- avoid needless changes to tool descriptions;
- avoid provider switching mid-session unless explicitly requested;
- log provider-reported cache hit/miss token counts where available.

Cache fingerprint is diagnostic only. A matching local hash does not prove a provider cache hit.
A cache miss may result from provider-side policy, cache expiry, routing, or other factors.
Never claim a cache hit from local prompt similarity alone.

## 10. Cost and usage accounting

Store per-request:
- timestamp;
- provider/model;
- input tokens;
- output tokens;
- cached input tokens;
- reasoning tokens if provided;
- raw usage payload;
- request latency;
- price schedule identifier;
- estimated cost and confidence.

Price tables are configurable and date-versioned. No prices are hardcoded as eternal truth.
If price schedule is missing, show token usage and “cost unavailable”.
Distinguish provider-reported cost from DeepForge estimate.

## 11. Project intelligence

Phase 2:
- ignore rules (`.gitignore`, `.deepforgeignore`);
- file inventory and language stats;
- Rust support via `rust-analyzer`/LSP where available;
- module and symbol graph;
- tests-to-source mapping where practical;
- repository map selected under token budget.

Do not index secrets, build output, vendor trees, or huge generated files by default.
Index can be rebuilt and must not become the source of truth over the repository.

## 12. Quality Engine

A task is verified only when configured acceptance checks have evidence.
- Inspect Git diff.
- Run targeted tests first.
- Run broader tests when justified.
- Capture exit code, command, duration, and bounded output.
- Review for scope creep, unsafe changes, and missing tests.
- Report skipped checks and reasons.

Phase 3: independent reviewer agent. Reviewer is read-only by default and reviews actual diffs,
not builder summaries.

## 13. Multi-agent orchestration (phase 3)

> **Deferred — ADR-007.** Multi-agent is out of the current roadmap; this
> section is kept as descriptive design intent, not a commitment.

Roles:
- Orchestrator: task decomposition, coordination, final report.
- Researcher: read-only repository investigation.
- Planner: plan and acceptance criteria.
- Builder: only writer in a workspace.
- Reviewer: read-only diff and test review.
- Debugger: diagnosis and proposed repair.

Concurrency policy:
- Multiple read-only researchers may run concurrently.
- One writer per workspace by default.
- Parallel writers require isolated Git worktrees and explicit merge/reconciliation.
- Avoid agents duplicating the same investigation.
- Delegate only when expected quality/time benefit exceeds added context and coordination cost.

## 14. Persistence

MVP: append-only JSONL event/session store, atomic writes for snapshots.
Phase 2: SQLite with migrations and transaction boundaries.

Persist:
- session metadata;
- conversation messages;
- tool calls/results;
- approval decisions;
- usage records;
- task state;
- compaction snapshots.

API keys are never persisted in session files.

## 15. CLI UX

Commands:
- `deepforge init`
- `deepforge doctor`
- `deepforge run <task>`
- `deepforge sessions`
- `deepforge cost [--session <id>]`
- `deepforge config`
- `deepforge resume <session-id>`

CLI should show:
- current model and provider;
- task/turn status;
- tool activity and approval prompts;
- token/cache/cost summary;
- clear stop reason.

No decorative dashboard before core runtime works.

## 16. Configuration

Precedence:
1. CLI flags
2. environment variables
3. project `.deepforge/config.json`
4. user config
5. safe defaults

Project config must not contain secrets. `.env` is local and gitignored.

## 17. Testing strategy

Unit:
- path boundary checks;
- tool schema validation;
- permission policy;
- usage normalization;
- cost calculation;
- session serialization;
- compaction preservation;
- loop stop conditions.

Integration:
- mocked OpenAI-compatible server;
- tool-call round trip;
- provider error and timeout;
- session resume;
- interrupted tool execution.

Evaluation:
- fixed task suite with pinned repository commit;
- same model/provider settings;
- success judged by tests and diff review;
- report median cost per successful task, cache hit rate, tool calls, retries, latency;
- compare DeepForge, Pi, OpenCode, and Aider only under equivalent conditions.

## 18. Roadmap

M0: project scaffold, config, provider contract, session and usage model.
M1: single-agent loop and safe read tools.
M2: approvals, write/command tools, recovery and tests.
M3: context engine, cache diagnostics, repository map.
M4: quality verification and benchmark harness.
M5: model router and multi-agent roles (deferred — ADR-007).
M6: MCP/LSP integration and plugin API.

## 19. Open decisions

- Exact DeepSeek model IDs and pricing must be verified at implementation time.
- Whether to use Chat Completions or another endpoint for specific reasoning/tool features.
- SQLite adoption timing.
- Windows shell policy and command allowlist.
- Optional alternative providers and local model adapters.

These decisions are configuration or implementation choices, not reasons to block the MVP.

# Architecture Decision Records

## ADR-001: Standalone TypeScript CLI
Decision: build an independent TypeScript/Node.js CLI.
Reason: reuse the mature TypeScript agent ecosystem while keeping runtime and UX under our control.
Consequence: no dependency on OpenCode internals; integrations can be added later.

## ADR-002: Single writer in MVP
Decision: only one agent may modify a workspace in MVP.
Reason: avoid race conditions, conflicting patches, and expensive reconciliation.
Consequence: parallel research is deferred until isolated worktrees exist.

## ADR-003: JSONL event persistence first
Decision: append-only JSONL for the first milestone.
Reason: inspectable, easy to recover, no native SQLite dependency during bootstrap.
Consequence: add schema versioning and migrate to SQLite if query volume justifies it.

## ADR-004: Provider-reported usage is authoritative
Decision: never infer cache hits from prompt hashes.
Reason: local prefix equality does not prove provider-side cache behavior.
Consequence: report unknown values as unknown; price estimates require a versioned price schedule.

## ADR-005: Explicit approval for side effects
Decision: file writes and shell execution require approval.
Reason: coding agents can damage user repositories; safety must be a runtime property.
Consequence: autonomous mode is a later opt-in feature with scoped policies.

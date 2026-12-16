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

## ADR-006: Reorder Stage 3–7
Decision: порядок Stage 3–7 = непрерывность (Context & Task State) → верификация (Quality & Completion) → прогресс (Progress Control) → интеллект (Project & Tool Intelligence) → экономика (Memory/Cache).
Reason: прогресс измерим только как дельта TaskState; evidence — единственный непротиворечивый критерий completed; кэш и интеллект строятся поверх стабилизированного контекста.
Consequence: Structured Compaction входит в Stage 3; Quality Engine раньше Progress Control; кэш и долговременная память отложены до Stage 7.

## ADR-007: No multi-agent / AgentForge now
Decision: multi-agent отложен (deferred); AgentForge не подключать.
Reason: текущая цель — надёжный single-agent с непрерывностью и доказуемостью; мультиагентность добавляет координационную стоимость без доказанной пользы.
Consequence: существующий spawnDeepforge() SDK остаётся generic-контрактом супервизора и не удаляется; multi-agent в SPECIFICATION помечен deferred, не стёрт.

## ADR-008: Fail-closed budget; unknown ≠ 0
Decision: неизвестная стоимость/usage = unknown (null), никогда 0. USD-лимит без прайс-листа — ошибка в doctor (fail-closed).
Reason: costEstimator absent делал USD-бюджет иллюзией; отсутствующий usage трактовался как 0 и обходил токен-бюджет.
Consequence: при unknown защита опирается на maxRequests/maxTokens/maxTurns; maxRequests проводится в конфиг; requirePriceForUsd=true по умолчанию.

## ADR-009: TaskState in Stage 3; runtime/model split
Decision: TaskState обязателен в Stage 3. Механические факты заполняет рантайм, семантику — модель через update_task_state.
Reason: состояние, заполняемое только моделью, становится непроверяемым утверждением; непрерывность требует машинных фактов.
Consequence: evidence-ссылки (evidenceIds) вместо строк; критерии/план резолвятся в evidence-пул.

## ADR-010: Non-destructive compaction; anchor fail-closed
Decision: компакция недеструктивна; TaskState не мутируется деструктивно; anchor-валидация fail-closed; transcript — источник правды.
Reason: деструктивное удаление evidence/ruled-out ломает верификацию Stage 4 и непрерывность.
Consequence: компакция трогает только контекст; якоря обязаны присутствовать в новом контексте, иначе компакция не применяется; любая компакция маркирована.

## ADR-011: Baseline before Stage 3; benchmark-proven stages
Decision: baseline фиксируется до Stage 3 (двойной прогон, шумовая полоса); каждый Stage доказывается бенчмарком сверх шума.
Reason: без baseline и шумовой полосы улучшение недоказуемо; LLM- nondeterminism требует медианы N=3.
Consequence: harness калибруется known-good/known-bad; пороги пре-регистрированы в gates.json; вето на задачу; wiring-гейт против мёртвых механизмов.

## ADR-012: Cache and LSP not before their stages; LSP read-only Rust-first
Decision: проектный кэш и долговременная память — не раньше Stage 7; LSP — не раньше Stage 6, только read-only, Rust-first.
Reason: ранний кэш/интеллект без стабилизированного контекста не даёт доказуемой пользы; write-операции LSP выходят за рамки analysis-helper.
Consequence: внутрисессионный кэш чтения (3.7) допустим как опора loop detection; LSP fallback на Symbol Index; никакого renameSymbol/WorkspaceEdit.

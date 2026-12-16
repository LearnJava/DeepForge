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

## ADR-013: Stage 5 L3 metrics, wiring derivation and fresh baseline (before live runs)

Decision (принято до live-прогонов Stage 5 Review):
1. **noProgressTokenShare** — механическая метрика из транскрипта и
   `bench-events.jsonl`: токены хода = `usage.promptTokens + completionTokens`
   из `llm_response` в порядке файла; ход progress-положителен, если хотя бы
   один успешный tool call за ход даёт сигнал, аналогичный Progress Tracker:
   новый путь `read_file`; успешный `write_file`/`apply_patch`; новый
   `add_verified_fact`, `mark_hypothesis` в `confirmed`/`rejected`, новый
   `completed` шаг `update_plan`; изменившийся результат тестовой команды
   (`run_command` с test-командой, сигнатура — первые 200 символов
   результата). `noProgressTokenShare = tokens_no_progress / tokens_total`;
   при отсутствии `bench-events`/нулевых токенах — `null` (не 0).
2. **noProgressTokenShareDelta** — цель гейта: `median(candidate) −
   median(baseline) < 0` (delta от double baseline; исправлена
   недостижимая форма `<0` для абсолютной доли).
3. **falseInterventions** — число trace-событий с непустым
   `payload.controllerStrategy` (`loop.detected`/`progress.stalled`), только в
   успешных (`metrics.success=true`) прогонах задач; агрегат — сумма по
   задачам за run, вердикт по медиане N=3. Порог пре-регистрирован: `<= 2`
   на 9-задачный run (бывший литерал `threshold` не имел числа).
4. **strategyChangeAfterLoop** — производный wiring-гейт (не отдельное
   событие): в trace одной сессии есть `loop.detected` с
   `controllerStrategy`/`nextAction`/`callKey`, за которым позже идёт
   не-заблокированный `tool.called` с другим `callKey`. В `tool.called` и
   `loop.detected` добавлен нормализованный `callKey`.
5. **Свежий baseline в том же окне:** Stage 5 выключен
   (`--progress off` → `DEEPFORGE_PROGRESS_ENABLED=false`), N=2 прогона
   9 задач; candidate — N=3 с включённым Stage 5. Исторический baseline
   `v0.2.0-stage2` не содержит trace/`progress.updated` и run-2 без
   `bench-events`, поэтому для no-progress метрики непригоден.
6. **Сохранение артефактов:** `scripts/benchmark.ts` копирует для каждой
   задачи `*.patch`, `*.transcript.jsonl`, `*.trace.jsonl`,
   `*.bench-events.jsonl`.

Reason: `benchmarks/gates.json` Stage 5 содержал нечисловой `<=threshold`,
недостижимый `<0` для доли и wiring-строку без события; метрики отсутствовали
в извлекателе, а исторический baseline не позволял вычислить долю
no-progress токенов. Решение владельца — вариант A в
`docs/questions/S5-REVIEW.md` (дополнительный бюджет ~6–7M на baseline и
~10M на candidate).

Consequence: числовые пороги остаются только в `benchmarks/gates.json`;
изменение сделано ADR до live-прогонов. Baseline и candidate измеряются в
одном окне и одном формате артефактов.

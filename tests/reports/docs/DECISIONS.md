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

## ADR-014: Stage 5 fix iteration — measurement, thresholds, observe-only, N and budget

Decision (принято до live-прогонов итерации 2; вердикт итерации 1 FAIL не
отменяется):
1. **Фиксированный workspace.** Для external-задач раннер использует каталог
   из `BENCH_WS_<TASKID>` (id в верхнем регистре, не-буквы/цифры → `_`), если
   переменная задана; иначе создаёт temp-каталог. Перед прогоном выполняется
   `git checkout <pinnedSHA> && git checkout -- . && git clean -fdx`. После
   прогона фиксированный каталог не удаляется, только сбрасывается git-состояние.
   Окружение сборки (`CARGO_TARGET_DIR`, `BENCH_GIT_TIMEOUT_MS`, ...) из `.env`
   передаётся и дочернему процессу агента, и acceptance-checks. Настройки
   Lumen (`RUSTC_WRAPPER`, `SCCACHE_SERVER_PORT`, `SCCACHE_DIR`,
   `CARGO_INCREMENTAL`, toolchain) не переопределяются.
2. **Шумовая полоса всех дельта-таргетов.** Дельта значима только если
   `|delta| > noise`, где `noise = max(baseline_runs) − min(baseline_runs)` по
   baseline-прогонам. Для delta-таргета без явного суффикса `beyond noise`
   дельта внутри шумовой полосы не является FAIL (не значима); явный суффикс
   `beyond noise` сохраняет строгую семантику: улучшение должно превышать шум.
3. **`noProgressTokenShare` (новая формула).** Доля **prompt-токенов** ходов,
   в которых не появилось ни одного элемента TaskState: новый
   `inspectedFile` с изменившимся hash (или новый путь), новый `verifiedFact`,
   смена статуса плана, изменение `testResult`, изменение `diff`.
   Восстанавливается офлайн из сохранённых транскриптов (`read_file`/записи/
   `update_task_state`/тестовые команды) и `bench-events.jsonl`
   (`llm_response.usage.promptTokens` в порядке файла). Прежняя формула давала
   пол ~0.4–0.7 на baseline, потому что считала прогрессом только первый путь
   `read_file` и узкий набор операций, а prompt+completion токены поисковых и
   повторно-читающих ходов попадали в no-progress.
4. **`falseInterventions` (новая формула).** Интервенция на ходу `t` (trace-
   событие с непустым `payload.controllerStrategy`: `loop.detected` /
   `progress.stalled`) ложная, если в окне `[t − w, t]` **или** `[t, t + w]`,
   где `w = maxStepsWithoutProgress` (по умолчанию 6), был прогресс по
   TaskState-дельтам из п.3. Считается по всем прогонам, а не только по
   успешным. Обоснование: контроллер вмешивается после серии ходов без
   прогресса; если прогресс случился в пределах окна реакции/окрестности
   срабатывания, интервенция была избыточной/ложной.
5. **Demotion `noProgressTokenShare`.** Метрика переводится из target в
   `observational`: шумовая полоса 0.10–0.40 превышает правдоподобный эффект
   (<0.05), метрика не дискриминирует. Жёсткие гейты Stage 5 остаются:
   `repeatedActionsHardReduction >= 0.30 beyond noise`, `successRate >= baseline`,
   `falseInterventions <= 2`, veto 0, probes и wiring зелёные.
6. **Резолв плейсхолдеров `benchmarks/gates.json`:** Stage 5 target
   `repeatedActionsHardReduction: ">= 0.30 beyond noise"`; Stage 5 guards
   `successRate: ">= baseline"`, `falseInterventions: "<= 2"`; Stage 5
   `observational.noProgressTokenShareDelta: "< 0"`; Stage 3 target
   `repeatedActionsDelta: "< 0 beyond noise"`; Stage 4 guards
   `completionRateSmallMedium: ">= baseline*0.9"`, `turns: "<= baseline*1.25"`;
   Stage 6 targets `"< baseline"`, guards `hardSuccess: ">= baseline"`,
   `indexTime: "<= 60000"`, `tokens: "<= baseline"`; Stage 7 guard
   `successRate: ">= baseline*0.98"`. Итерация 1 этим не отменяется.
7. **Observe-only.** `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED` (дефолт `true`):
   при `false` детектор пишет `loop.detected`/`progress.*`, контроллер не
   вмешивается. Используется для аблации P3.
8. **N прогонов.** Пре-регистрировано: baseline N=3, candidate N=5
   (`runsPerTask=5`, `baselineRunsPerTask=3`, `candidateRunsPerTask=5`).
   Обоснование: шумовые полосы сопоставимы с эффектом.
9. **Бюджет.** 100 000 000 токенов выделяется только на Stage 5; лимиты фаз:
   P3 ≤ 6M, P5 ≤ 3M, P6 ≤ 18M на итерацию, P7 ≤ 18M, резерв ≤ 55M. Итерация 1
   израсходована; осталось две итерации фикса.

Reason: итерация 1 дала FAIL из-за трёх разных дефектов (преждевременная
остановка `hard-ext-01`, thrashing `medium-02`, рост повторов `hard-resume-01`),
а также из-за дефектов измерения (шумовая полоса не применялась ко всем
дельтам, `falseInterventions` считал все интервенции на успешных задачах,
плейсхолдеры в `gates.json`). Без исправления измерения повторный live-прогон
недискриминативен.

Consequence: пороги и формулы зафиксированы до прогонов итерации 2; изменение
после прогонов запрещено. ADR-013 остаётся в силе; его вердикт FAIL и
израсходованный бюджет не пересматриваются.


## ADR-015: Owner budget extension for Stage 5 fix phases

Decision (решение владельца в ходе итерации 2, 2026-12-17): лимит фазы
Stage 5 fix можно тратить до **30 000 000 токенов**, если расход даёт
полезный сигнал; общий лимит Stage 5 — 100 000 000 токенов, другие этапы
не тратить.

Reason: первоначальный лимит P3 6M был превышен аблацией «детектор без
контроллера» (N=3, 7 378 501 токенов), которая дала однозначный сигнал:
контроллер — главный источник вреда, observe-only детектор безвреден.
Владелец разрешил продолжить фазу в пределах 30M вместо STOP.

Consequence: пороги `gates.json`, формулы ADR-013/014 и вердикт итерации 1
(FAIL) не менялись. Фактический расход P3 — 7 378 501 токенов (включая
2 344 289–2 617 434 на прогон). Остальные фазы (P4=0, P5=3M, P6=18M на
итерацию, P7=18M, резерв) — по прежним лимитам, если владелец отдельно не
изменит их.


## ADR-016: Stage 5 fix STOP — 3 итерации L3 без PASS, пересмотр подхода

Decision (2026-12-17, по стоп-правилу Stage 5 fix): остановить fix-итерации
Stage 5 после трёх L3 FAIL подряд; Stage 5 по L3 **не принят**, P7 и
остальные этапы не запускать до решения владельца о пересмотре подхода/
гейтов Stage 5 (см. docs/questions/S5-STOP.md).

Reason:
1. Итерация 1 — FAIL (исходный S5-REVIEW), итерация 2 — FAIL
   (successRate 0.6667 < 0.7778, 
epeatedActionsHardReduction -0.2500),
   итерация 3 — FAIL (successRate 0.6667 < 0.7778,
   
epeatedActionsHardReduction -0.6000). Probes, wiring
   (strategyChangeAfterLoop: 5 в i2, 13 в i3), veto (0),
   falseInterventions (1 <= 2), observational 
oProgressTokenShare —
   PASS; не проходят два жёстких гейта.
2. 
epeatedActionsHardReduction >= 0.30 beyond noise с шумовой полосой
   max-min по baseline на малом целом счётчике математически недостижим:
   в i3 baseline Hard repeatedActions [4,11,5] (медиана 5, noise 7,
   относительный шум 1.4) требует candidateMedian < -3.5; в i2
   [11,12,13] (медиана 12, noise 2) требует < 6.4, при этом
   hard-lumen-01 manual-gated не решается ни в baseline, ни в candidate,
   а hard-resume-01 содержит легитимные post-kill re-read, которые
   считаются 
epeatedActions.
3. successRate >= baseline (7/9): hard-lumen-01 и medium-03 не решаются
   в baseline (0/3), максимум candidate 7/9; флапинг small-01/02/03 и
   hard-ext-01 вызван не Stage 5 (cmd.exe vs заявленный PowerShell,
   pre-existing красные тесты фикстур, git stash собственного фикса в
   smoke), при veto=0 и falseInterventions=1. P4-фиксы устранили
   преждевременный stalled, thrashing medium-02 (0/3 → 3/3/…), снизили
   hard-lumen повторы (6–11 → 1–2), дали wiring и falseInterventions<=2,
   но не могут изменить пре-регистрированные пороги/шум.
4. Потрачено: P3 7 378 501 + P5 2 298 523 + P6 i2 20 981 137 + P6 i3
   20 762 455 = 51 420 616 токенов (P1/P2/P4 — 0; историческая итерация 1
   ≈9.10M; всего ≈60.5M из 100M). Дальнейшие live-прогоны без нового ADR
   и решения владельца запрещены.

Consequence: Stage 5 остаётся FAIL/BLOCKED по L3; enchmarks/gates.json,
task JSON и промпты после P1 не менялись, вердикт итерации 1 не отменён.
Владельцу предложены варианты в docs/questions/S5-STOP.md: (A) пересмотр
целей/шумовой полосы/агрегации Stage 5 через новый ADR до прогонов,
(B) отдельная задача на устранение не-Stage-5 флапинга (shell/фикстуры),
(C) зафиксировать Stage 5 BLOCKED/частично принятый по L2. Все артефакты
итераций 2–3 сохранены в enchmarks/reviews/stage-5-i{2,3}/ и
enchmarks/baselines/stage5-fix-i{2,3}/.

# DeepForge — Implementation Status

Фактическое состояние: **Stage 2 (process-per-session) завершён**;
**phase 0.3 (benchmark harness) реализован**; **0.4 двойной live baseline — partial** (блокер `run-2/*.bench-events.jsonl`, см. `benchmarks/baselines/v0.2.0-stage2/REPORT.md`); **0.5 acceptance script реализован** (Stage 3: 3.1–3.10 done; S3-REVIEW — BLOCKED; Stage 4: 4.1–4.6 done; S4-REVIEW — BLOCKED, live L3 не выполнялся из-за бюджета 9.7M/10M; Stage 5: 5.1–5.3 done; S5-REVIEW — L3 выполнен по ADR-013, verdict **FAIL**; Stage 6: 6.1–6.5 done; S6-REVIEW — BLOCKED, live L3 не выполнялся (бюджет исчерпан, гейты требуют ADR); Stage 7: 7.1–7.4 done; S7-REVIEW — BLOCKED, live L3 не выполнялся (бюджет исчерпан, гейты требуют ADR); см. `benchmarks/reviews/stage-3/REPORT.md`, `benchmarks/reviews/stage-4/REPORT.md`, `benchmarks/reviews/stage-5/REPORT.md`, `benchmarks/reviews/stage-6/REPORT.md`, `benchmarks/reviews/stage-7/REPORT.md`, `docs/questions/S3-REVIEW.md`, `docs/questions/S4-REVIEW.md`, `docs/questions/S5-REVIEW.md`, `docs/questions/S6-REVIEW.md`, `docs/questions/S7-REVIEW.md`).
Tag `v0.2.0-stage2` (merge `97863c2`, PR #1). **277 automated tests pass.**
Актуальный план этапов: `docs/IMPLEMENTATION_PLAN.md` (single source of truth).
Legend: ✅ implemented · 🟡 partial · ❌ missing

## Verified state

- `npm install` ✅ · `npm run typecheck` (src + tests) ✅ · `npm run build` ✅
- `npm test` → **277/277 passing** (node:test via `tsx --test tests/`)
- Live DeepSeek smoke test ✅ (tool round-trip, resume, cache hits, reasoning tokens)
- Real-process integration tests ✅ (parallel sessions, lock conflict → exit 3,
  crash→resume, stop→resume, JSONL event log, headless env mode)

## Module matrix

| Module | Status | Notes |
|---|---|---|
| `src/cli.ts` | ✅ | run/resume/sessions/session show\|export/usage/cost/doctor/init + REPL; headless env mode; exit codes 0/1/2/3/4/5/130 |
| `src/config.ts` | ✅ | zod env schema + `.deepforge/config.json`, file < env |
| `src/runtime/agent.ts` | ✅ | agent loop, budgets, loop detection, structured compaction wiring, context builder/resume wiring, write-ahead `tool.intent`, onEvent hook |
| `src/runtime/permissions.ts` | ✅ | categories + deny/ask/allow/session |
| `src/runtime/session-lock.ts` | ✅ | PID liveness, ownership token, atomic stale recovery |
| `src/runtime/event-log.ts` | ✅ | opt-in JSONL event log (`DEEPFORGE_EVENT_LOG`, v:1) |
| `src/observability/*` + `scripts/trace-view.ts` | ✅ | JSONL trace (`<id>.trace.jsonl`, `DEEPFORGE_TRACE_ENABLED` default true): `tool.called`, `context.compacted`, `loop.detected`; `trace-view` CLI reconstructs context decisions |
| `src/sdk.ts` | ✅ | `spawnDeepforge()` — process contract for supervisors |
| `src/storage/session-store.ts` | ✅ | JSONL transcript, `.state.json` (incl. `mutatingToolUsed`, `pendingIntents`), usage, snapshots |
| `src/task/*` | ✅ | TaskState + Evidence (3.3): atomic flat session files, updater, evidence ids |
| `src/context/scanner.ts` | ✅ | Workspace Scanner (3.4): ignore rules, binary/large detection, language+manifest stats, limits, content-hash cache |
| `src/context/repo-map.ts` | ✅ | Repository Map (3.5): text map ≤2000 tokens (tree, entry points, manifests, key dirs, languages), session cache invalidated by scanner input hash |
| `src/context/{types,budgeter,builder}.ts` | ✅ | Context Builder L0–L5 + Budgeter (3.6): priority budgets, layer truncation with marker, `formatAsMessages`, wired into `Agent.run()` |
| `src/context/file-cache.ts` | ✅ | Session file read cache (3.7): content-hash hits, `file.cache_hit`, invalidation on write/patch, wired into `Agent` read_file dispatch |
| `src/context/compaction.ts` | ✅ | Structured compaction (3.8): threshold/resume/manual triggers, TaskState extraction via Updater, L5 summary, fail-closed anchor validation, `context.compacted` with `dropped[]`; reconciliation vs last 20 messages + expanded anchors (3.10) |
| `src/context/resume.ts` | ✅ | Resume/Recovery (3.9): TaskState+Evidence → ContextPack first user message, plan mismatch detection, unconfirmed side-effect injection, ruled-out file read guard |
| `src/quality/diff-inspector.ts` | ✅ | Diff Inspector (4.1): unstaged+staged git diff, hunk parsing, in/out-of-scope сверка с changedFiles/планом, suspicious (500+ строк, forbidden paths), Evidence `diff` |
| `src/quality/test-discovery.ts` | ✅ | Test Discovery (4.2): cargo workspace `-p`, npm test (node:test/vitest/jest), pytest, go test; команды + тестовые файлы, связь с changedFiles; не запускает |
| `src/quality/test-runner.ts` | ✅ | Test Runner (4.3): запуск через PermissionGate (allow/ask/deny/session), timeout `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS` (120000), capture stdout/stderr/exitCode/duration, TaskState testResults + Evidence, trace `test.run`; baseline в git worktree HEAD с cleanup; `run_command`-тесты в `Agent.run()` эмитят `test.run` |
| `src/quality/failure-classifier.ts` | ✅ | Failure Classifier (4.4): фиксированная таксономия `test_failure \| compile_error \| infra_failure \| timeout \| flaky \| pre_existing`; эвристики по exit code/выводу/timedOut; flaky только pass после одного ретрая; pre_existing только с evidence baseline-прогона (`baseline:true` + `evidenceId`, совпадение класса и команды) |
| `src/quality/completion-verifier.ts` | ✅ | Completion Verifier + гейт (4.5): criteria proven с резолвящимися evidenceIds, последний релевантный тест pass / явный waiver / pre_existing с baseline evidence, out-of-scope diff, blocked plan без объяснения; user-feedback, `completion.checked`, лимит retry → `not_completed` |
| `src/quality/policy.ts` | ✅ | Side-Effect Policy (4.6): forbiddenPaths (дефолт `[".git",".env"]`), allowedPaths/allowedCommands (exact/glob), проверка write_file/apply_patch/run_command перед permission gate, блок + trace `policy.violation` в `Agent.run()` |
| `src/progress/tracker.ts` | ✅ | Progress Tracker (5.1): сигналы прогресса (новые inspectedFiles/verifiedFacts, resolved hypothesis, plan completed, test result change, diff change), formula score, stall по steps/tokens, trace `progress.updated` (score per turn) + `progress.stalled`, wired в `Agent.run()` |
| `src/progress/loop-detection.ts` | ✅ | Semantic Loop Detection (5.2): пять типов (identical, semantic similarity ≥ threshold, revisit unchanged file > max, A-B-A-B alternation в окне, search loop), `LoopDetectionResult`, trace `loop.detected`, wired в `Agent.run()` |
| `src/progress/controller.ts` | ✅ | Next Action Controller (5.3): эскалация стратегий на stall/loop (switch_tool → narrow_scope → record_lesson → block_and_compact), блок косметического дрейфа параметров, остановка status `stalled` после 2 critical no-progress окон, wired в `Agent.run()` |
| `src/intelligence/symbols.ts` | ✅ | Symbol Index (6.1): regex-индекс Rust (`struct/trait/impl/fn/mod/enum`) и TS (`function/class/interface/type/variable/enum`), `SymbolEntry` с dependencies/usedBy, `build/find/getDependencies/getDependents` |
| `src/intelligence/deps.ts` | ✅ | Dependency Graph (6.2): рёбра файлов по TS import/export-from и Rust `mod`/`use` (`crate/self/super`), direct/transitive dependents с циклами, `impact` report + связь с RepoMap (`repoMap` hash/text) |
| `src/intelligence/test-map.ts` | ✅ | Test-to-Source Map (6.3): тест→источник по именам/импортам/inline Rust `#[cfg(test)]`/lcov `TN:`+`SF:`, обратная связь source→tests, `cargo test -p <package>` по Cargo.toml workspace |
| `src/intelligence/lsp.ts` | ✅ | Rust Analyzer / LSP (6.4): read-only `definition`/`references`/`hover`/`diagnostics`/`documentSymbol`, guard методов, отклонение server `workspace/applyEdit`, fallback на Symbol Index, один провайдер на workspace; конфиг `DEEPFORGE_INTELLIGENCE_ENABLED` (true) / `DEEPFORGE_INTELLIGENCE_LSP_ENABLED` (false) |
| `src/intelligence/tool-selector.ts` | ✅ | Tool Selector + Re-read Check (6.5): `shouldReread` (кэш 3.7), выбор самого узкого инструмента (search/list/summary/symbol/full), symbol→range read в `Agent.run()` с trace `symbolQuery`, `file.cache_hit` с `blocked:true`, side-effects не авто-повторяются |
| `src/memory/{project,error}.ts` | ✅ | Project/Error Memory (7.1): `.deepforge/memory.json`, запись только из `verifiedFacts` с резолвящимся evidence (гипотезы/секреты отклоняются), `confidence *= 0.95` за период неиспользования, `error signature→fix` lookup перед повтором; wired в `Agent.run()` с trace `memory.retrieval`; `DEEPFORGE_MEMORY_ENABLED` (true) |
| `src/memory/cache.ts` | ✅ | Multi-level Cache + Invalidation (7.2): file content / read-only tool results / context pack; hash-first invalidation + workspace fingerprint + TTL; writes/commands/network never cached; stats; wired в `Agent.run()` с trace `cache.hit`; `DEEPFORGE_CACHE_ENABLED`/`DEEPFORGE_CACHE_TTL_MS` |
| `src/memory/prefix.ts` | ✅ | Prompt Prefix + Provider Cache Analytics (7.3): stable L0+L1(+L2) prefix без timestamps/random IDs; provider-reported cached tokens/hit rate (ADR-004); wired в `Agent.run()` с trace `prefix.built`/`cache.analytics` |
| `src/memory/cost-optimizer.ts` | ✅ | Cost Optimization (7.4): анализ trace `context.built`/`context.compacted`/`tool.called` — используемые/неиспользуемые слои, избыточные read-only вызовы; удаление trace-unused L2/L4 без потери recall (L0/L1/L3/L5 неприкосновенны); wired в `Agent.run()`/resume (`getCostAnalysis()`) |
| `src/tools/index.ts` + tools/* | ✅ | 9 tools incl. `update_task_state`, schema validation, path/symlink protection |
| `src/provider/deepseek.ts` | ✅ | retry/backoff, timeout, abort, reasoning_content |
| `src/usage/*` | ✅ | usage normalization, price schedules, cost ledger |
| `src/benchmark/*` + `scripts/benchmark.ts` | ✅ | task schema (proof/guard roles), clone-URL resolution, isolated workspace prep, acceptance checks with verify-file injection, activity invariant, vacuous-task guard, mechanical metrics incl. ADR-013 `noProgressTokenShare`/`falseInterventions`, JSON+MD reports, kill-resume watcher, `--progress on|off`, per-task trace/transcript/bench-events artifact persistence and workspace cleanup; `npm run benchmark` |
| `src/benchmark/acceptance.ts` + `scripts/acceptance.ts` | ✅ | Stage Review verdict engine: gates.json gates (probe/target/guard/wiring/veto/final), median N=3, double-baseline noise band, delta beyond noise, per-task veto, trace wiring presence incl. derived `strategyChangeAfterLoop` (ADR-013), `REPORT.md`; `npm run acceptance -- --stage N`; exit 0 PASS / 1 FAIL |

## Tests

✅ **277 tests**: provider, agent, loop detection, hardening, permissions,
session-store+lock, tools, usage/budget (7) + budget fail-closed (9:
`tests/budget.test.ts`) + trace (6: `tests/trace.test.ts`) + task-state
(10: `tests/task-state.test.ts`) + scanner (6: `tests/scanner.test.ts`) +
repo-map (3: `tests/repo-map.test.ts`) + context-builder (8:
`tests/context-builder.test.ts`) + file-cache (3: `tests/file-cache.test.ts`) +
compaction (17: `tests/compaction.test.ts`) + resume (6: `tests/resume.test.ts`) + diff-inspector (4: `tests/diff-inspector.test.ts`) + test-discovery (5: `tests/test-discovery.test.ts`) + test-runner (6: `tests/test-runner.test.ts`) + failure-classifier (8: `tests/failure-classifier.test.ts`) + completion-verifier (10: `tests/completion-verifier.test.ts`) + policy (6: `tests/policy.test.ts`) + progress-tracker (7:
`tests/progress-tracker.test.ts`) + loop-detection (8:
`tests/loop-detection.test.ts`) + next-action-controller (6:
`tests/controller.test.ts`) + symbols (5: `tests/symbols.test.ts`) + deps (3: `tests/deps.test.ts`) + test-map (2:
`tests/test-map.test.ts`) + lsp (4: `tests/lsp.test.ts`) + 6 real-process
integration tests
(`tests/process/process.test.ts`) + memory (7: `tests/memory.test.ts`) + cache (6: `tests/cache.test.ts`) + prefix (4: `tests/prefix.test.ts`) + cost-optimizer (5: `tests/cost-optimizer.test.ts`) + 34 benchmark harness tests
(`tests/benchmark.test.ts`, mock provider, no API key): schema/metrics/
calibration/isolation/probe/reReadRatio (9) + clone-URL resolve (7) +
harness correctness — cwd, activity invariant, vacuous/guard/manual-gated,
injection lifecycle, patch ordering (8) + 0.3.2 fidelity — flat/nested
tool_calls, golden counts, timeout marker, params timeout, workspace-prep
isolation, kill boundary (9) + ADR-013 progress share/false interventions (1)
+ 7 acceptance engine tests
(`tests/acceptance.test.ts`: all gates met, per-task veto, delta within
noise band, missing wiring events, metric gaming via guard, unmet/missing
probes, derived `strategyChangeAfterLoop`; report written to temp dir) +
benchmark single-writer lock (2: `tests/benchmark-lock.test.ts`).

## Stage 3–7 (not started)

| Area | Status |
|---|---|
| `src/observability/*` (Stage 3.1) | ✅ done: trace writer + `trace-view` |
| `src/task` (Stage 3.3) | ✅ done: TaskState + Evidence, updater, `update_task_state` |
| `src/context/scanner.ts` (Stage 3.4) | ✅ done: workspace scan, ignore rules, limits, content-hash cache, Rust workspace manifests |
| `src/context/repo-map.ts` (Stage 3.5) | ✅ done: repo map text, entry points, token budget, session cache by scanner input hash |
| `src/context/{types,budgeter,builder}.ts` (Stage 3.6) | ✅ done: L0–L5 context pack, priority budgeter, message formatting, `context.built` |
| `src/context/file-cache.ts` (Stage 3.7) | ✅ done: session read cache by content hash, `file.cache_hit`, invalidation on write/patch |
| `src/context/compaction.ts` (Stage 3.8) | ✅ done: structured compaction, anchor validation fail-closed, `context.compacted` with `dropped[]` |
| `src/context/resume.ts` (Stage 3.9) | ✅ done: TaskState+Evidence resume ContextPack, `resume.mismatch`, write-ahead `tool.intent`, unconfirmed side effects, ruled-out guard |
| Compaction test matrix (Stage 3.10) | ✅ done: 10 synthetic anchor sessions, reconciliation, forced hook (`benchmarks/compaction-recall/`) |
| `src/quality` (Stage 4) | 🟡 4.1 done (diff-inspector); 4.2 done (test-discovery); 4.3 done (test-runner); 4.4 done (failure-classifier); 4.5 done (completion-verifier); 4.6 done (policy); S4-REVIEW BLOCKED (без live L3, бюджет 9.7M/10M) |
| `src/progress` (Stage 5) | 🟡 5.1 done (progress tracker); 5.2 done (semantic loop detection); 5.3 done (next action controller); S5-REVIEW done — L3 verdict FAIL (targets/guards/veto, probes+wiring green; `benchmarks/reviews/stage-5/REPORT.md`) |
| `src/intelligence`, LSP (Stage 6) | 🟡 6.1 done (`src/intelligence/symbols.ts`: regex Symbol Index Rust/TS, find/dependencies/dependents); 6.2 done (`src/intelligence/deps.ts`: граф импортов/модулей/use, транзитивный impact, связь с RepoMap); 6.3 done (`src/intelligence/test-map.ts`: test→source по имени/импортам/lcov, source→tests, `cargo test -p`); 6.4 done (`src/intelligence/lsp.ts`: read-only LSP, fallback на Symbol Index, guard/no workspace edit, конфиг intelligence); 6.5 done (`src/intelligence/tool-selector.ts`: re-read check + symbol/narrow selection, wired в `Agent.run()`, trace `symbolQuery`/`file.cache_hit`); S6-REVIEW BLOCKED (без live L3; гейты Stage 6 требуют ADR, бюджет исчерпан; `benchmarks/reviews/stage-6/REPORT.md`) |
| `src/memory`, project cache (Stage 7) | 🟡 7.1 done (`src/memory/{project,error}.ts`: `.deepforge/memory.json`, verifiedFacts-only, decay, error→fix, secrets rejected, wired в `Agent.run()`/trace `memory.retrieval`, `DEEPFORGE_MEMORY_ENABLED`); 7.2 done (`src/memory/cache.ts`: multi-level cache file/tool/context, hash-first invalidation, TTL, stats, wired в `Agent.run()`/trace `cache.hit`, `DEEPFORGE_CACHE_ENABLED`/`DEEPFORGE_CACHE_TTL_MS`); 7.3 done (`src/memory/prefix.ts`: stable L0+L1(+L2) prefix, provider-reported cache analytics, wired в `Agent.run()`/trace `prefix.built`+`cache.analytics`); 7.4 done (`src/memory/cost-optimizer.ts`: trace-based layer usage + redundant read-only calls, removes unused L2/L4 without recall loss, wired в `Agent.run()`/resume через `getCostAnalysis()`); S7-REVIEW BLOCKED (без live L3; гейты Stage 7 требуют ADR, бюджет исчерпан; `benchmarks/reviews/stage-7/REPORT.md`) |
| Benchmark harness (phase 0.3) | ✅ harness done |
| Benchmark baseline (phase 0.4) | 🟡 partial-final (2026-12-16): 18 прогонов (9×2) и `REPORT.md` есть, цифры сверены с `report.json`; blocked/не снято — `run-2/*.bench-events.jsonl` не сохранены (known issue #13), повтор запрещён бюджетом ≈9.7M/10M (см. `REPORT.md`, `docs/questions/0.4.md` Addendum 5–6) |
| Benchmark acceptance run engine (phase 0.5, `scripts/acceptance.ts`) | ✅ engine implemented (`src/benchmark/acceptance.ts` + CLI; `npm run acceptance -- --stage N`); S3-REVIEW и S4-REVIEW BLOCKED по бюджету (≈9.7M/10M, остаток ≈0.3M), candidate runs/traces отсутствуют; S5-REVIEW выполнен live L3 по ADR-013: verdict FAIL (`benchmarks/reviews/stage-5/REPORT.md`); S6-REVIEW BLOCKED без live L3 (бюджет не выделен, гейты Stage 6 невычислимы без ADR; `benchmarks/reviews/stage-6/REPORT.md`); S7-REVIEW BLOCKED без live L3 (бюджет не выделен, гейты Stage 7 невычислимы без ADR; `benchmarks/reviews/stage-7/REPORT.md`) |

## Stage 3 progress

### 3.1 Observability — done (2026-12-16)

#### Что сделано
- `src/observability/events.ts`: `TraceEventType` (Приложение C, все 18 типов) и `TraceEvent { ts, sessionId, type, payload }`.
- `src/observability/trace.ts`: `TraceWriter` (JSONL append в `.deepforge/sessions/<id>.trace.jsonl`), `readTrace` (пропуск corrupt-строк), `reconstructContextDecisions` / `formatTraceView`.
- `SessionStore.sessionPath(sessionId, extension)` — доступ к путям плоского layout (обратно совместимо, валидация id сохранена).
- `Agent`: при `traceEnabled` (из `config.trace.enabled`, env `DEEPFORGE_TRACE_ENABLED`, дефолт `true`) пишет `tool.called` на каждый tool call, `loop.detected` при срабатывании loop-guard, `context.compacted` при срабатывании `enforceHistoryLimit` (с `dropped[]`, `messagesBefore/After`, `kept`). `onEvent` и transcript JSONL не изменены, event-log не дублируется.
- `scripts/trace-view.ts`: чтение трейса по session id или пути файла, реконструкция решений контекста (`--workspace`, `--json`).

#### Тестирование
- `npm test` → 112/112 pass (новые `tests/trace.test.ts`: 6 тестов, включая 4 обязательных имени).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: live-бенчмарк требует API-ключ и бюджетных ограничений; L2-приёмка закрыта unit/integration-тестами (по трейсу прогона видны `tool.called` и `context.compacted` с `dropped[]`/`kept`).

#### Открытые вопросы / блокеры
- Нет.

#### Следующий шаг
- 3.3 TaskState + Evidence (`feat/stage3-task-state`).

### 3.2 Финансовый контроль fail-closed — done (2026-12-16)

#### Что сделано
- `src/runtime/agent.ts`: при отсутствии `costEstimator` или его `undefined`
  стоимость помечается unknown (`costUsd: null`, `costUnknown: true`),
  счётчик `requestsWithoutCostEstimate` инкрементируется, в трейс идёт
  `budget.cost_unknown` (`no_cost_estimator` / `cost_unavailable`).
  `checkBudget` не сравнивает unknown cost с 0; token/request-лимиты
  продолжают действовать; при превышении — `budget.exceeded` в трейсе.
  Добавлен `getBudgetReport(): BudgetReport` (`requestsUsed`, `tokensUsed`,
  `costUsd: number|null`, `costTracking: "known"|"unknown"`, `warnings[]`).
- Отсутствующий `usage` провайдера: запрос считается в `requests`, токены не
  добавляются как 0, `requestsWithoutUsage++`, стоимость unknown
  (`missing_usage`, estimator не вызывается), в отчёте
  `warnings` о неполном token accounting; персистится в `.state.json`.
- `src/config.ts`: `DEEPFORGE_BUDGET_REQUESTS` → `budget.maxRequests`,
  `DEEPFORGE_REQUIRE_PRICE_FOR_USD` (bool, дефолт true) →
  `budget.requirePriceForUsd`; старые конфиги без новых env читаются.
- `src/types.ts`: `Budget.requirePriceForUsd`, `BudgetReport`.
- `src/cli.ts`: `doctor` завершается ошибкой (exit 2), если задан
  `maxCostUsd` и нет пригодного прайса для модели при `requirePriceForUsd`
  (дефолт); при явном opt-out — warning и выход 0; `runAgent` при opt-out
  пишет warning в stderr, трейс `budget.cost_unknown` эмитит агент.
- `src/storage/session-store.ts`: обратно совместимое расширение
  `RuntimeState.totals` (`costUsd: number|null`, `costUnknown`,
  `requestsWithoutCostEstimate`, `requestsWithoutUsage`), старые state-файлы
  нормализуются в агенте.
- `tests/budget.test.ts`: 8 обязательных тестов задачи + 1 на новые env и
  doctor opt-out. Документация: `docs/TEST_COVERAGE_MAP.md`, `.env.example`,
  `README.md`.

#### Тестирование
- `npm test` → 121/121 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.2 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. Вне scope остался runner-нейтрализатор бюджетов (known issue #12);
  канал `DEEPFORGE_BUDGET_REQUESTS` теперь доступен.

#### Следующий шаг
- 3.4 Workspace Scanner (`feat/stage3-scanner`).

### 3.3 TaskState + Evidence — done (2026-12-16)

#### Что сделано
- `src/task/types.ts`: финальные интерфейсы `TaskState`, `Evidence`,
  `AcceptanceCriterion`, `PlanStep`, `emptyTaskState`.
- `src/task/store.ts`: персистентность `.deepforge/sessions/<id>.task-state.json`
  и `<id>.evidence.json` (плоский layout, атомарная запись tmp+rename);
  `loadTaskState`/`loadEvidence` различают `ok`/`missing`/`corrupt`;
  `makeEvidenceId` = `ev_` + sha1(`${type}:${ref}:${summary}:${at}`).slice(0,16).
- `src/task/updater.ts`: `TaskStateUpdater` с методами `addDecision`,
  `addVerifiedFact`, `markHypothesis`, `updateInspectedFile`, `addTestResult`,
  `setNextAction`, `updatePlan`, `addFailedAttempt`, `addOpenQuestion`
  (+ `setGoal`, `addConstraint`, `addCriterion`, `setCriteria`, `addChangedFile`,
  `addEvidence`); каждый пишет `taskstate.updated`, `updatePlan` — `plan.updated`,
  новые evidence — `evidence.added`. Ссылки на evidence валидируются;
  evidence/verifiedFacts/ruled-out записи не удаляются никогда.
- `src/tools/task-state-tools.ts`: tool `update_task_state` (zod-валидация
  строгих операций семантики, category `read`, session-internal, без
  workspace-эффектов); зарегистрирован в `createDefaultTools()`.
- `src/runtime/agent.ts`: загрузка TaskState+Evidence в `run()`, fail-safe
  отказ при corrupt state/evidence (до обращения к провайдеру); автозаполнение
  из tool-событий: `read_file` → `inspectedFiles` (+sha1 hash), `write_file`/
  `apply_patch` → `changedFiles`, тестовые команды `run_command` →
  `testResults` + `Evidence(test)`. `ToolContext` расширен `sessionId` и
  `taskStateUpdater` (обратно совместимо).
- `tests/task-state.test.ts`: 10 тестов, включая все 8 обязательных имён,
  плюс reachability `update_task_state` из `Agent.run()` и автозаполнение
  `changedFiles`/`testResults`.

#### Тестирование
- `npm test` → 131/131 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.3 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет.

#### Следующий шаг
- 3.4 Workspace Scanner (`feat/stage3-scanner`).

### 3.4 Workspace Scanner — done (2026-12-16)

#### Что сделано
- `src/context/scanner.ts`: `scanWorkspace(root, options?)` → `WorkspaceInfo`
  (`root`, `files[{path,language,size,hash,large,isTest}]`, `manifests`,
  `languages` = counts, `totalFiles`, `truncated`).
- Рекурсивный обход: `.gitignore` (корневой и вложенные) + `.deepforgeignore`
  (root) с поддержкой `!`, `/`, `dir/`, `*`, `**`, `?`, `[...]`; skip
  `.git`/`node_modules`/`target`/`dist`/`build`, symlink не обходятся.
- Бинарные файлы пропускаются (NUL в первых 8KB); файлы
  `> largeFileBytes` индексируются с `large: true`; язык по расширению/имени
  + манифесты (`Cargo.toml`, `package.json`, `pyproject.toml`, `go.mod`, …);
  Cargo workspace `[workspace] members` раскрывается в манифесты;
  `isTest` по `*.test.*`/`*.spec.*`/`test_*`/`tests*/`/`__tests__/`.
- Лимиты `maxFiles`/`maxDepth`/`timeoutMs` → остановка обхода и
  `truncated: true`; content-hash sha256; опциональный `ScanCache`
  (path → size+mtimeMs+hash) переиспользует hash неизменённых файлов.
- `src/config.ts`: `DEEPFORGE_SCANNER_MAX_FILES` (20000),
  `DEEPFORGE_SCANNER_MAX_DEPTH` (12), `DEEPFORGE_SCANNER_TIMEOUT_MS` (15000),
  `DEEPFORGE_SCANNER_LARGE_FILE_BYTES` (524288) → `config.scanner`.
- `tests/scanner.test.ts`: 6 обязательных тестов (gitignore, binaries, large,
  limits+config env, rust workspace, incremental by hash).
- `.env.example`: новые переменные сканера.

#### Тестирование
- `npm test` → 137/137 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 3.4 (live-бенчмарк не
  запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. `scanWorkspace` пока не подключён к `Agent.run()` — по плану это
  делается потребителями 3.5 (Repository Map) и 3.6 (Context Builder).

#### Следующий шаг
- 3.5 Repository Map (`feat/stage3-repo-map`).

### 3.5 Repository Map — done (2026-12-16)

#### Что сделано
- `src/context/repo-map.ts`: `buildRepoMap(info, { maxTokens?, cache? })` →
  `RepoMap { text, estimatedTokens, hash, cached }`.
- Текстовая карта: статистика языков, манифесты, entry points
  (`index/main/cli/app/server.*`, `cmd/*/main.go`, `src/main.rs`/`src/lib.rs`),
  дерево верхнего уровня и ключевые директории (до 2 уровней, с числом файлов);
  оценка токенов `chars/4`, по умолчанию лимит 2000 токенов, при превышении
  хвост отбрасывается с маркером `...[truncated]`.
- Кэш в сессии (`RepoMapCache`, по аналогии со `ScanCache`): ключ
  `root|maxTokens`, инвалидация по `workspaceInputHash(info)` (sha256 путей,
  content-hash файлов, манифестов и `truncated`).
- `tests/repo-map.test.ts`: 3 обязательных теста (`contains entry point`,
  `within token budget`, `invalidates on hash change`).

#### Тестирование
- `npm test` → 140/140 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 3.5 (live-бенчмарк не
  запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. Как и `scanWorkspace` (3.4), `buildRepoMap` пока не подключён к
  `Agent.run()` — подключение выполняется в 3.6 (Context Builder, L2_repoMap).

#### Следующий шаг
- 3.6 Context Builder L0–L5 + Budgeter (`feat/stage3-context-builder`).

### 3.6 Context Builder L0–L5 + Budgeter — done (2026-12-16)

#### Что сделано
- `src/context/types.ts`: `ContextPack` (L0_goal, L1_plan, L2_repoMap,
  L3_files, L4_recent, L5_history, totalEstimatedTokens, dropped),
  `ContextLayer`, `LayerBudgets`.
- `src/context/budgeter.ts`: `estimateTokens` (`chars/4`), бюджеты по
  умолчанию 10/15/15/30/20/10%, приоритет L0>L1>L3>L2>L4>L5; L0/L1 никогда
  не режутся (warning при превышении бюджета), остальные слои усекаются
  внутри слоя с маркером `...[truncated]`; `dropped[]` фиксирует усечённые/
  отброшенные слои.
- `src/context/builder.ts`: `buildContextPack(input, options)` собирает слои
  (goal+criteria, plan+nextAction+openQuestions+lessons, repo map, files,
  recent messages, history); `formatAsMessages(pack, recentMessages)` —
  L0→system, L1–L3/L5→user-блок, L4→реальные сообщения с очисткой orphan
  tool-сообщений/незавершённых tool-call групп (pairing не ломается).
- `src/config.ts`: `DEEPFORGE_CONTEXT_ENABLED` (true),
  `DEEPFORGE_CONTEXT_MAX_TOKENS` (32000),
  `DEEPFORGE_CONTEXT_LAYER_BUDGETS` (JSON) → `config.context`.
- `src/runtime/agent.ts`: при включённом контексте строит ContextPack из
  TaskState + Repository Map (кэш на инстансе агента) + inspected/changed
  files, подставляет L0 в system и user-блок L1–L3/L5 в messages, эмитит
  `context.built` (layers sizes, totalEstimatedTokens, dropped).

#### Тестирование
- `npm test` → 148/148 pass (новые `tests/context-builder.test.ts`: 8 тестов,
  включая все 6 обязательных имён + reachability `context.built` из
  `Agent.run()` + config env).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.6 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. В 3.6 контекст строится один раз в начале `Agent.run()`; пересборка
  на каждом ходу/структурная компакция — 3.7–3.8.

#### Следующий шаг
- 3.7 Внутрисессионный кэш чтения (`feat/stage3-file-cache`).

### 3.7 Внутрисессионный кэш чтения — done (2026-12-16)

#### Что сделано
- `src/context/file-cache.ts`: `FileCache` (`Map<path, {hash, content, summary, readAt}>`),
  `get(path, hash)` — hit только при совпадении content-hash, `set`, `invalidate`,
  `clear`, `has`, `size`; `hashContent` (sha256).
- `src/runtime/agent.ts`: кэш на инстансе агента (session-only, in-memory).
  В `dispatchTool` для полного `read_file` (без offset/limit, не sensitive,
  не binary, в пределах maxFileBytes) читается hash файла: при совпадении —
  содержимое из кэша без вызова инструмента, событие трейса `file.cache_hit`
  (`path`, `hash`, `summary`, `progress: false`), автозаполнение TaskState
  пропускается (чтение не считается прогрессом). После успешного `write_file`
  или `apply_patch` затронутые пути инвалидируются.
- `tests/file-cache.test.ts`: 3 обязательных теста (`hit on unchanged hash`,
  `invalidate on write`, `miss on changed hash`), включая интеграционный
  прогон через `Agent.run()` с `createDefaultTools()`.

#### Тестирование
- `npm test` → 151/151 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.7 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. Ranged-чтения и `search_text` не кэшируются; внешние изменения через
  `run_command` кэш не инвалидируют (при следующем `read_file` hash меняется →
  miss). Потребитель «не прогресс» — Stage 5.1/5.2.

#### Следующий шаг
- 3.8 Structured Compaction (`feat/stage3-compaction`).

### 3.8 Structured Compaction — done (2026-12-16)

#### Что сделано
- `src/context/compaction.ts`: `compactHistory()` — структурированная компакция:
  - Триггеры: токены истории > `DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD` (0.8)
    от бюджета (min `context.maxTokens`, `maxHistoryChars/4`), при `resume`
    (принудительно до цикла), ручной вызов `compactHistory(..., {reason:"manual"})`.
  - Извлечение из истории через `TaskStateUpdater` (идемпотентно): решения,
    verified facts (при наличии evidence), гипотезы, inspected/changed files,
    test results, failedAttempts из `update_task_state` и ошибок инструментов.
  - L5-саммари из TaskState; сборка `ContextPack` (L0–L5), маркер
    `[context compaction]` в L0 (не усекается), фраза «see session transcript
    on disk» удалена.
  - Anchor-валидация fail-closed: все verifiedFacts, decisions, open-критерии,
    in_progress-шаги обязаны присутствовать в новом контексте; иначе компакция
    не применяется и эмитится `context.compacted` с `applied:false`/`error`/
    `missingAnchors`, сообщения не меняются.
  - Успех: история в памяти заменяется сообщениями `ContextPack` (транскрипт
    на диске не изменяется), эмитится `context.compacted` с `reason`,
    `messagesBefore/After`, `layers`, `dropped[]`.
- `src/runtime/agent.ts`: `enforceHistoryLimit()` удалён; вместо него
  `compactHistory()` на каждом ходу по порогу и перед resume; транскрипт
  больше не дописывается событием `compacted`.
- `src/config.ts`: `DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD` (0.8, (0,1]).
- Тесты `tests/compaction.test.ts` (5): порог + событие с `dropped[]`,
  fail-closed при пропавшем якоре, извлечение из истории, resume-триггер,
  парсинг конфига. Полная матрица компакции — отдельный пункт 3.10.

#### Тестирование
- `npm test` → 156/156 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.8 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. Матрица якорей/принудительная компакция/reconciliation — пункт 3.10.

#### Следующий шаг
- 3.9 Resume / Recovery + intent-log (`feat/stage3-resume`).

### 3.9 Resume / Recovery + intent-log — done (2026-12-16)

#### Что сделано
- `src/context/resume.ts`: `buildResumeContext()` — собирает ContextPack из
  сохранённых TaskState + Evidence (L0 goal/criteria, L1 plan/nextAction/lessons,
  L2 repo map, L3 files со статусом ruled-out, L5 полная сводка состояния и
  Evidence); pack идёт первым user-сообщением после system. `detectPlanMismatch()`
  — расхождение `nextAction` с открытым/in_progress шагом плана.
  `markUnconfirmedIntents()` / `formatUnconfirmedSideEffectsMessage()` —
  пометка started-без-finished intent'ов и user-сообщение о неподтверждённых
  сайд-эффектах. `hashIntentArgs()` — стабильный hash аргументов (порядок
  ключей не важен).
- `src/storage/session-store.ts`: `RuntimeState.mutatingToolUsed` и
  `pendingIntents[]` (`{callId, toolName, argsHash, startedAt, status,
  unconfirmed?}`); старые `.state.json` без полей загружаются с дефолтами
  `false`/`[]`.
- `src/runtime/agent.ts`: перед исполнением любого не-read tool пишется
  write-ahead intent + `tool.intent` (до `tool.called`), статус переводится в
  `finished` после исполнения; `mutatingToolUsed` персистится и учитывается при
  verification snapshot после resume. При resume: `resume.mismatch` в трейс,
  стартовавшие intent'ы помечаются `unconfirmed` и не повторяются
  автоматически, инъекция user-сообщения о неподтверждённых сайд-эффектах,
  контекст пересобирается из TaskState+Evidence с учётом ruled-out файлов.
  `read_file` по ruled-out файлу с неизменённым hash не исполняется (возвращает
  finding/hash из TaskState); изменённый файл читается заново.
- Тесты `tests/resume.test.ts` (6): обязательные `kill at 50% then resume no
  re-research`, `persists mutatingToolUsed`, `does not auto-retry unconfirmed
  side effect`, `logs resume mismatch`, `ruled-out not re-read without reason`
  + re-read после изменения файла.

#### Тестирование
- `npm test` → 162/162 pass (новые `tests/resume.test.ts`: 6 тестов).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 3.9 (live-бенчмарк
  не запускался, лимит токенов не расходовался).

#### Открытые вопросы / блокеры
- Нет. Матрица компакции/якорей — пункт 3.10.

#### Следующий шаг
- 3.10 Compaction Test Matrix (`feat/stage3-recall`).

### 3.10 Compaction Test Matrix — done (2026-12-16)

#### Что сделано
- `benchmarks/compaction-recall/sessions.json`: 10 синтетических сессий
  (filler pairs 0…18) с якорями: решение, отброшенная гипотеза + причина,
  результат теста, изменённый файл, урок неудачной попытки;
  `README.md` и `REPORT.md` с фактической матрицей.
- `src/context/compaction.ts`:
  - `reconcileTaskState(state, messages)` — двусторонняя сверка TaskState с
    последними 20 сообщениями (`state_only` / `message_only`); расхождения
    возвращаются в `CompactionResult.divergences` и логируются в payload
    `context.compacted`.
  - `requiredAnchors` расширен якорями 3.10 (rejected hypothesis + reason,
    test command/summary, changed files, failed-attempt lesson) —
    anchor-валидация остаётся fail-closed.
- `src/runtime/agent.ts` + `tests/helpers.ts`: хук `AgentOptions.forceCompaction`
  (true → ручная компакция до следующего хода, `reason: "manual"`).
- `tests/compaction.test.ts`: +12 тестов — `anchor 1…10 survives compaction in
  state and context`, `reconciliation logs divergence`, `forced compaction hook
  works`.

#### Тестирование
- `npm test` → 174/174 pass (`tests/compaction.test.ts` — 17/17).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: 3.10 — синтетическая L2-матрица компакции, live-бенчмарк не
  требуется (Stage Review S3-REVIEW отдельным пунктом).

#### Открытые вопросы / блокеры
- Нет.

#### Следующий шаг
- S3-REVIEW Stage 3 Review (`docs/stage3-review`).

### S3-REVIEW Stage 3 Review — BLOCKED (2026-12-16)

#### Что сделано
- Владелец выбрал вариант A: зафиксировать пункт как BLOCKED без live-прогонов
  сверх предохранителя 10M токенов.
- Создан отчёт-заглушка `benchmarks/reviews/stage-3/REPORT.md` с фактическими
  причинами блокера (без выдуманных метрик/verdict); эскалация и resolution —
  в `docs/questions/S3-REVIEW.md`.
- Указатель `STAGE3-TASKS.md:190` удалён из `STATUS-P1.md`.

#### Тестирование
- `npm test` → 174/174 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — см. гейт ветки.

#### Live-прогон
- Не выполнялся: остаток бюджета ≈0.3M из 10M; N=3 candidate-прогона 9 задач
  требуют ≈10M+ токенов. Stage 3 не принят по L3.

#### Открытые вопросы / блокеры
- Блокер: дополнительный live-бюджет (~10M+ токенов) на N=3 candidate-прогона
  и сохранение trace-артефактов раннером (known issue #13); отдельное
  решение/пункт — формальный `probes.json` и CI-probe reReadRatio ≤ 20%.

#### Следующий шаг
- 4.1 Diff Inspector (`feat/stage4-diff`).

## Stage 4 progress

### 4.1 Diff Inspector — done (2026-12-16)

#### Что сделано
- `src/quality/diff-inspector.ts`: `inspectDiff(workspace, options)` запускает
  `git diff --no-color --no-ext-diff --unified=0` для unstaged и `--cached`
  (staged), объединяет изменения по пути, парсит hunks
  (`oldStart/oldLines/newStart/newLines/header/added/removed`), считает
  insertions/deletions и формирует `DiffAnalysis` (`changedFiles`, `outOfScope`,
  `suspicious`, `summary`).
- Сверка с областью: если передан `changedFiles` (TaskState) или `plan`
  (path-токены из описаний), файлы вне области помечаются `inScope:false` и
  попадают в `outOfScope`; без scope-входа все файлы считаются in-scope.
- Подозрительные изменения: forbidden paths (дефолт `[".git", ".env"]`,
  severity high) и крупные правки ≥500 строк (severity medium, порог
  настраивается).
- `diffEvidence(analysis, at)` создаёт `Evidence` типа `diff`.

#### Тестирование
- `npm test` → 178/178 pass (новые `tests/diff-inspector.test.ts`: 4 теста —
  `detects changed files`, `identifies out-of-scope`, `flags large changes`,
  `parses hunks`; реальный git-репозиторий во временном каталоге).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 4.1; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Модуль пока не подключён к `Agent.run()`: по плану 4.1 меняет только
  `src/quality/diff-inspector.ts`, подключение — в 4.5 (Completion Verifier).

#### Следующий шаг
- 4.2 Test Discovery (`feat/stage4-test-discovery`).

### 4.2 Test Discovery — done (2026-12-16)

#### Что сделано
- `src/quality/test-discovery.ts`: `discoverTests(workspace, { changedFiles? })`
  возвращает `{ commands, testFiles, changedFileTests }`, ничего не запуская.
  Сканирование — через `scanWorkspace` (3.4).
- Детект фреймворков: Cargo (root workspace `members` → `cargo test -p <package>`
  по каждому члену; одиночный крейт → `cargo test`), Node по `package.json`
  (`vitest`/`jest` по зависимостям или test-скрипту, иначе `node:test` по
  `--test`/`node:test`; команда `npm test`), `pytest` (конфиг или
  python-тесты), `go test ./...` по каждому `go.mod`.
- Связь с `changedFiles`: изменённый тестовый файл маппится сам на себя,
  иначе подбираются тестовые файлы, чьё имя содержит stem изменённого файла
  (`src/math.ts` → `tests/math.test.ts`).

#### Тестирование
- `npm test` → 183/183 pass (новые `tests/test-discovery.test.ts`: 5 тестов —
  `detects cargo workspace`, `detects node:test`,
  `detects vitest and jest from package.json`, `maps tests to changed files`,
  `detects pytest and go test`).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 4.2; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Модуль пока не подключён к `Agent.run()`: по плану 4.2 меняет только
  `src/quality/test-discovery.ts`, подключение — в 4.3/4.5.

#### Следующий шаг
- 4.3 Test Runner (`feat/stage4-test-runner`).

### 4.3 Test Runner — done (2026-12-16)

#### Что сделано
- `src/quality/test-runner.ts`: `runTests(workspace, options)` — discovery (или
  переданные `commands`) и последовательный запуск команд через существующий
  `PermissionGate` (тот же контракт, что `run_command`: `execute`→`classifyCommand`,
  `deny`→без запуска, `ask`→`askUser`/`session`-grant, без обработчика — fail-closed).
- Захват `stdout`, `stderr`, `exitCode`, `durationMs`, `timedOut`; timeout по
  `options.timeoutMs` / `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS` (дефолт 120000);
  timeout убивает дерево процессов (`taskkill /T /F` на Windows, SIGKILL иначе).
- Результат пишется в `TaskState.testResults` (+ Evidence `test`) через
  `TaskStateUpdater`, если передан `updater`; trace-событие `test.run` эмитится
  через `trace` (payload: command, exitCode, durationMs, timedOut, passed,
  denied, baseline, evidenceId).
- `runBaselineTests(workspace, options)` создаёт `git worktree add <tmp> HEAD`
  (pre-change при незакоммиченных правках), запускает те же команды в worktree,
  пишет baseline Evidence (`ref: baseline:<command>`, без добавления в
  `testResults`) и всегда удаляет worktree (`git worktree remove --force`,
  fallback `rm -rf` + `git worktree prune`).
- `src/config.ts`: `quality.testTimeoutMs` из `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS`.
- `src/runtime/agent.ts`: `run_command` с тестовой командой в `Agent.run()`
  по-прежнему автозаполняет `testResults`/Evidence и теперь эмитит `test.run`.

#### Тестирование
- `npm test` → 189/189 pass (новые `tests/test-runner.test.ts`: 6 тестов —
  `runs suite via permission gate`, `captures exit code and output`,
  `respects timeout`, `baseline run in worktree`,
  `Agent run_command test emits test.run`, `reads timeout from config env`).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 4.3; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. `runTests`/`runBaselineTests` пока вызываются напрямую; автоматический
  запуск релевантных тестов на завершении и классификация `pre_existing` —
  в 4.4–4.5. `test.run` уже достижим из `Agent.run()` через `run_command`.

#### Следующий шаг
- 4.4 Failure Classifier (`feat/stage4-classifier`).

### 4.4 Failure Classifier — done (2026-12-16)

#### Что сделано
- `src/quality/failure-classifier.ts`: `classifyFailure(result, { previousAttempt?, baseline? })`
  возвращает `{ class, reason, baselineEvidenceId?, retried? }` или `null` для чистого pass.
- Таксономия фиксирована: `FAILURE_CLASSES = test_failure | compile_error |
  infra_failure | timeout | flaky | pre_existing`.
- Эвристики: `timedOut`/timeout в error → `timeout`; `error[`/`error TS`/
  could not compile → `compile_error`; import/build/ENOENT/EACCES/denied/
  отсутствие exit code → `infra_failure`; FAILED/assert/AssertionError или
  ненулевой exit code → `test_failure`; pass после единственной предыдущей
  неудачной попытки → `flaky` (`retried: true`).
- `pre_existing` выставляется только при наличии baseline-прогона с
  `baseline: true`, непустым `evidenceId`, совпадающими командой и классом
  отказа; evidence id возвращается явно в `baselineEvidenceId` и `reason`,
  молчаливого `pre_existing` нет.
- Модуль пока библиотечный: вызывается напрямую/из 4.5 (completion gate);
  `Agent.run()` его не вызывает, т.к. scope 4.4 — только файл классификатора.

#### Тестирование
- `npm test` → 197/197 pass (новые `tests/failure-classifier.test.ts`: 8
  тестов — по тесту на каждый класс, `pre-existing requires baseline
  evidence`, фиксированность таксономии).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 4.4; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Автоматический retry тестов и интеграция классификатора в
  `completion-verifier` — в 4.5.

#### Следующий шаг
- 4.5 Completion Verifier + гейт (`feat/stage4-completion-gate`).

### 4.5 Completion Verifier + гейт — done (2026-12-16)

#### Что сделано
- `src/quality/completion-verifier.ts`: `verifyCompletion({ state, evidence, diff? })`
  → `{ verdict: "completed" | "not_completed", reasons[], preExistingEvidenceId?, testsNotRequiredReason? }`.
  Проверки: все criteria `proven` с непустыми резолвящимися evidenceIds;
  последний релевантный `testResults` pass с валидным test-evidence, либо
  явная запись `tests not required` в `decisions` с непустым `reason`, либо
  `pre-existing` исключение только с baseline failure evidence (`ref =
  baseline:<command>`, summary `baseline fail/error/timeout`); нет
  `diff.outOfScope`; нет blocked шагов плана без объяснения
  (openQuestion/failedAttempt/decision/evidenceIds).
- `src/runtime/agent.ts`: при включённом `quality` текстовый ответ без
  tool_calls — provisional; проверка через `verifyCompletion` + `inspectDiff`
  (не-git workspace не блокирует), trace `completion.checked` (`verdict`,
  `reasons`, `attempt`); при `not_completed` feedback инжектится
  user-сообщением (не tool-result), счётчик попыток; после
  `maxVerificationRetries` → новый статус `AgentStatus.not_completed`.
- `src/config.ts`: `DEEPFORGE_QUALITY_ENABLED` (true),
  `DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES` (3) → `config.quality`;
  `src/cli.ts`: `quality` передаётся в Agent, exit code `not_completed` = 7.
- `src/types.ts`: `AgentStatus` + `"not_completed"`; `tests/helpers.ts`:
  опциональный `quality` в `makeAgent`; `.env.example`: новые переменные.
- `tests/completion-verifier.test.ts`: 10 тестов, включая все 7 обязательных
  имён (`blocks done without tests`, `allows with evidence`, `blocks dangling
  evidenceId`, `blocks out-of-scope diff`, `feedback is user message not tool
  result`, `caps verification retries`, `pre-existing only with baseline
  evidence`), плюс waiver, blocked plan, config env.

#### Тестирование
- `npm test` → 207/207 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 4.5;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Автоматический запуск релевантных тестов на завершении не входит в
  scope 4.5 (гейт проверяет уже записанные `testResults`/Evidence).

#### Следующий шаг
- 4.6 Side-Effect Policy (`feat/stage4-policy`).

### 4.6 Side-Effect Policy — done (2026-12-16)

#### Что сделано
- `src/quality/policy.ts`: `SideEffectPolicy` (`checkPath`, `checkCommand`,
  `checkToolCall`) + `DEFAULT_FORBIDDEN_PATHS = [".git", ".env"]`.
  Запрещённые пути (exact/префикс каталога/сегмент на любой глубине/glob),
  optional `allowedPaths` (exact/префикс/glob, forbidden имеет приоритет),
  optional `allowedCommands` (точная строка или glob, `*`/`?`). Проверяются
  `write_file`, все `edits` в `apply_patch`, `run_command`.
- `src/runtime/agent.ts`: при включённом `quality` политика проверяется перед
  permission gate (до approval prompt и исполнения); нарушение возвращает
  tool-сообщение `Blocked by side-effect policy: ...` и пишет trace
  `policy.violation` (`callId`, `tool`, `kind`, `target`, `reason`). Политика
  поверх permission gate, не песочница.
- `src/config.ts`: `DEEPFORGE_QUALITY_FORBIDDEN_PATHS` (JSON, дефолт
  `[".git",".env"]`), `DEEPFORGE_QUALITY_ALLOWED_PATHS` (optional JSON),
  `DEEPFORGE_QUALITY_ALLOWED_COMMANDS` (optional JSON) → `config.quality`;
  невалидный JSON / не-массив строк → ошибка загрузки конфига.
- `src/observability/events.ts`: тип `policy.violation`; `tests/helpers.ts`:
  policy-поля в `quality` для `makeAgent()`; `.env.example`: новые переменные.
- `tests/policy.test.ts`: 6 тестов, включая обязательные
  `blocks forbidden path`, `blocks disallowed command`, `allows within policy`,
  плюс блокировка в `Agent.run()` + trace, разрешённая запись в `Agent.run()`,
  env/дефолты/валидация конфига.

#### Тестирование
- `npm test` → 213/213 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 4.6;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет.

#### Следующий шаг
- S4-REVIEW Stage 4 Review (гейты) (`docs/stage4-review`).

### S4-REVIEW Stage 4 Review — BLOCKED (2026-12-16)

#### Что сделано
- Владелец выбрал вариант A: зафиксировать пункт как BLOCKED без live-прогонов
  сверх предохранителя 10M токенов.
- Создан отчёт-заглушка `benchmarks/reviews/stage-4/REPORT.md` с фактическими
  причинами блокера (без выдуманных метрик/verdict); эскалация и resolution —
  в `docs/questions/S4-REVIEW.md`.
- Указатель `STAGE4-TASKS.md:90` удалён из `STATUS-P1.md`.

#### Тестирование
- `npm test` → 213/213 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — см. гейт ветки.

#### Live-прогон
- Не выполнялся: остаток бюджета ≈0.3M из 10M; N=3 candidate-прогона 9 задач
  требуют ≈10M+ токенов. Stage 4 не принят по L3.

#### Открытые вопросы / блокеры
- Блокер: дополнительный live-бюджет (~10M+ токенов) на N=3 candidate-прогона
  и сохранение trace-артефактов раннером (known issue #13); отдельное
  решение/пункт — формальный `probes.json` и CI-probe `falseCompletion=0`.

#### Следующий шаг
- 5.1 Progress Tracker (`feat/stage5-tracker`).

## Stage 5 progress

### 5.1 Progress Tracker — done (2026-12-16)

#### Что сделано
- `src/progress/tracker.ts`: `ProgressTracker` (конфиг `ProgressConfig`,
  дефолты `enabled: true`, `maxStepsWithoutProgress: 6`,
  `maxTokensWithoutProgress: 20000`). Первое наблюдение задаёт baseline.
  Учитываются только реальные сигналы: новые `inspectedFiles` (новый путь =
  cache miss/новое чтение), новые `verifiedFacts`, разрешённые гипотезы
  (`confirmed`/`rejected`), переход пункта плана в `completed`, изменение
  результата теста по команде, изменение diff-отпечатка. Повторное чтение
  того же файла, повторный поиск, перефразирование nextAction/решений не
  считаются прогрессом.
- `progressScore = min(1, (newFacts*2 + newFiles + planCompleted*3 +
  testResultChanges*2 + diffChanges) / 10)` за ход; `resolvedHypotheses`
  сбрасывают счётчик stagnation, но в формулу не входят (как в плане).
- Stall: счётчики steps/tokens без прогресса сбрасываются при любом реальном
  сигнале; `stalled` при достижении любого порога.
- `src/runtime/agent.ts`: трекер создаётся при `progress.enabled` (baseline по
  TaskState до цикла), наблюдение на каждом ходу (TaskState + diff fingerprint
  через `inspectDiff` + токены хода). Trace: `progress.updated` каждый ход с
  `progressScore` и сигналами; `progress.stalled` при первом достижении
  порога. Не блокирует завершение (интервенции — 5.3).
- `src/observability/events.ts`: тип `progress.updated`.
- `src/config.ts`: `DEEPFORGE_PROGRESS_ENABLED` (true),
  `DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS` (6),
  `DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS` (20000) → `config.progress`.
- `src/cli.ts`: `progress: config.progress` передаётся в Agent;
  `tests/helpers.ts`: опциональный `progress` в `makeAgent()`; `.env.example`.
- `tests/progress-tracker.test.ts`: 7 тестов, включая обязательные
  `counts only real signals`, `re-read is not progress`, `score formula`,
  `stall after N steps`, плюс token-порог, интеграция `Agent.run()`
  (`progress.updated` per turn + `progress.stalled`) и env/дефолты.

#### Тестирование
- `npm test` → 220/220 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 5.1;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. `progress.stalled` пока только фиксируется в трейсе; смена стратегии и
  остановка `stalled` — пункт 5.3.

#### Следующий шаг
- 5.2 Semantic Loop Detection (`feat/stage5-loop-detection`).

### 5.2 Semantic Loop Detection — done (2026-12-16)

#### Что сделано
- `src/progress/loop-detection.ts`: `LoopDetector` и
  `LoopDetectionResult { type, confidence, evidence, suggestedStrategy }`.
  Пять типов: `identical` (тот же вызов и результат ≥ repeatLimit; существующий
  persisted repeat-guard в `Agent.dispatchTool` сохранён), `semantic`
  (нормализация пути/ключевых слов запроса/диапазонов, token-overlap +
  Levenshtein ≥ `similarityThreshold`, без embeddings; для `read_file` —
  только пересекающиеся диапазоны), `revisit` (файл прочитан >
  `maxRevisitCount` раз с неизменным content-hash, смена hash сбрасывает
  счётчик, опора на кэш 3.7/TaskState hash), `alternation` (A-B-A-B в
  скользящем окне `loopWindow`), `search_loop` (разные запросы с 0 новых
  файлов или совпадающим hash результата).
- `src/runtime/agent.ts`: детектор создаётся при `progress.enabled` и получает
  наблюдение по каждому исполненному tool call; найденный цикл пишет trace
  `loop.detected` с `type`, `confidence`, `evidence`, `suggestedStrategy`.
  Интервенции/смена стратегии не выполняются (5.3).
- `src/config.ts`: `DEEPFORGE_PROGRESS_LOOP_WINDOW` (6),
  `DEEPFORGE_PROGRESS_SIMILARITY_THRESHOLD` (0.8),
  `DEEPFORGE_PROGRESS_MAX_REVISIT_COUNT` (3) → `config.progress`.
- `tests/loop-detection.test.ts` (8 тестов): по тесту на каждый тип,
  `legitimate re-read after change not flagged`,
  `parameter drift on genuinely different ranges not false-positive`,
  интеграция `Agent.run()` с trace `loop.detected`.
- `tests/progress-tracker.test.ts`: расширены ожидания `config.progress`
  новыми ключами 5.2.

#### Тестирование
- `npm test` → 228/228 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 5.2;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Доставка `suggestedStrategy` в действие — 5.3.

#### Следующий шаг
- 5.3 Next Action Controller (`feat/stage5-controller`).

### 5.3 Next Action Controller — done (2026-12-16)

#### Что сделано
- `src/progress/controller.ts`: `NextActionController` — эскалация стратегий
  по порядку `switch_tool → narrow_scope → record_lesson → block_and_compact`
  на stall/loop; `record_lesson` возвращает `failedAttempt` с `lesson`,
  `block_and_compact` — `openQuestion` + `forceCompaction`; `callKey`
  нормализует аргументы (регистр/пробелы/порядок ключей/дрейф range) и
  блокирует тот же вызов с косметическим дрейфом после `loop.detected`;
  `observeProgress` после 2 critical no-progress окон возвращает
  `stop_stalled`.
- `src/runtime/agent.ts`: контроллер подключён к `progress.updated`/stall и
  `loop.detected`; `setNextAction` (всегда отличается от предыдущего),
  `addFailedAttempt`+`lesson`, `addOpenQuestion`, блокировка плана и
  принудительная компакция на следующем ходу; feedback модели — user-сообщение;
  косметический повтор блокируется tool-сообщением без исполнения; остановка
  возвращает статус `stalled`.
- `src/types.ts`: `AgentStatus` дополнен `stalled`; `src/cli.ts`: `stalled: 8`.
- `tests/controller.test.ts`: 6 тестов (4 обязательных имени + 2 интеграционных
  probe на `Agent.run()`: остановка `stalled`, запись lesson и блокировка
  дрейфа после `loop.detected`).

#### Тестирование
- `npm test` → 234/234 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 5.3;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Stage Review (S5-REVIEW) не начат и по протоколу требует L3.

#### Следующий шаг
- S5-REVIEW Stage 5 Review (`docs/stage5-review`).

### S5-REVIEW Stage 5 Review — done (2026-12-17)

#### Что сделано
- Владелец выбрал вариант B (доп. бюджет) и затем вариант A в Addendum 1:
  принят `docs/DECISIONS.md` ADR-013 до live-прогонов — формулы
  `noProgressTokenShare` (транскрипт + `bench-events.jsonl`, механические
  progress-сигналы хода), `falseInterventions` (trace-события с
  `controllerStrategy` в успешных прогонах), delta-цель
  `noProgressTokenShareDelta`, производный wiring `strategyChangeAfterLoop`
  (loop.detected → другой `tool.called` по `callKey`), порог
  `falseInterventions <= 2`; `benchmarks/gates.json` обновлён в рамках ADR.
- `src/benchmark/metrics.ts`/`report.ts`: новые метрики; `acceptance.ts` —
  производный wiring; `src/runtime/agent.ts`: `callKey` в `tool.called` и
  `loop.detected`; `scripts/benchmark.ts`: `--progress on|off`, копирование
  `*.trace.jsonl`, `*.transcript.jsonl`, `*.bench-events.jsonl` для каждой
  задачи, очистка временного workspace после задачи (фикс ENOSPC) и
  single-writer lock `benchmark.lock` от конкурентных прогонов.
- L2 probes: `stallChangesStrategy` (3 теста контроллера) и
  `healthyRunNoFalsePositive` (2 теста loop-detection) зелёные →
  `benchmarks/reviews/stage-5/probes.json`.
- Live L3: свежий double baseline `--progress off`
  (`benchmarks/baselines/stage5-progress-off/run-{1,2}`) и N=3 candidate
  (`benchmarks/reviews/stage-5/runs/run-{1,2,3}`), traces в
  `benchmarks/reviews/stage-5/traces/`; `npm run acceptance -- --stage 5`
  записал `benchmarks/reviews/stage-5/REPORT.md`.

#### Тестирование
- `npm test` → 238/238 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.
- `npm run acceptance -- --stage 5` → exit 1, verdict **FAIL**:
  probes PASS; targets FAIL (`repeatedActionsHardReduction = -1.1905`,
  `noProgressTokenShareDelta = +0.0093`); guards FAIL (`successRate 0.5556`
  vs baseline `0.7778`, `falseInterventions = 16` vs `<= 2`); wiring PASS
  (`loop.detected` 170, `strategyChangeAfterLoop` 151); veto FAIL
  (`hard-ext-01`, `medium-02`).

#### Live-прогон
- Baseline run-1: 7/9 success, 2 362 713 токенов; run-2: 7/9, 1 656 372.
- Candidate run-1: 5/9, 933 871; run-2: 5/9, 1 132 578; run-3: 6/9, 954 101.
- Инциденты: две прерванные попытки baseline run-2 из-за ENOSPC потратили
  ≈2.06M токенов; итог S5-REVIEW ≈9.10M токенов (baseline ≈6.08M, candidate
  ≈3.02M). `costUsd: null` (ADR-008). Stage 5 не принят по L3.

#### Открытые вопросы / блокеры
- L3 FAIL: контроллер/детектор дают ложные интервенции, растят repeatedActions
  на Hard, снижают success rate и ломают hard-ext-01/medium-02; нужны отдельные
  fix-пункты и повторный Stage Review (итерация 1 из 3, пороги не менялись).
- LSP не переносится раньше Stage 6 (данных нет, ADR-012).

#### Следующий шаг
- Stage 6.1 Symbol Index (`feat/stage6-symbols`) по `STATUS-P1.md`, отдельно
  от фиксов Stage 5 по решению владельца.

## Stage 6 progress

### 6.1 Symbol Index — done (2026-12-17)

#### Что сделано
- `src/intelligence/symbols.ts`: `createSymbolIndex()` возвращает
  `SymbolIndex { build, find, getDependencies, getDependents }` и
  `SymbolEntry { name, kind, file, line, exported, dependencies, usedBy }`.
- Regex-fallback (tree-sitter не добавлялся, ADR не вводился): Rust kinds
  `struct/trait/impl/fn/mod/enum` (pub-видимость → `exported`, `impl Trait for
  Type` → `kind:"impl"`, имя типа), TS kinds `function/class/interface/type/
  variable/enum` (`export`/`export default` → `exported`); comment-строки
  пропускаются; `impl<T> Foo<T>` и `use ...;` / `import ... from` разбираются.
- `build(input)` принимает путь workspace (через `scanWorkspace` 3.4) или
  готовый `WorkspaceInfo`; зависимости символа — индексные имена из импортов
  и символов того же файла, встречающиеся в теле символа (до следующего
  символа); `usedBy` — обратная связь; `getDependencies(name)` и
  `getDependents(name)` возвращают связанные `SymbolEntry[]`.
- `tests/symbols.test.ts`: 5 тестов, включая обязательные
  `indexes rust struct/trait/impl`, `indexes ts function/class`,
  `find by name`, плюс dependencies/dependents (TS import и Rust use).

#### Тестирование
- `npm test` → 243/243 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 6.1; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Как и `scanWorkspace`/`buildRepoMap`, `SymbolIndex` пока библиотечный:
  подключение к `Agent.run()`/trace `symbolQuery` — потребители 6.2–6.5
  (Dependency Graph, Tool Selector) и Stage 6 Review.

#### Следующий шаг
- Stage 6.2 Dependency Graph (`feat/stage6-deps`).

### 6.2 Dependency Graph — done (2026-12-17)

#### Что сделано
- `src/intelligence/deps.ts`: `createDependencyGraph()` возвращает
  `DependencyGraph { build, getDependencies, getDependents,
  getTransitiveDependents, impact }`.
- `build(input)` принимает путь workspace (через `scanWorkspace` 3.4) или
  `WorkspaceInfo`, читает TS/JS (`import`/`export ... from`, side-effect и
  dynamic import) и Rust (`mod`, `use` с `crate/self/super`, вложенные
  `use`-деревья); относительные импорты и модули резолвятся в файлы
  workspace (включая TS `.js`→`.ts` и `index.*`, Rust `foo.rs`/`foo/mod.rs`);
  комментарии игнорируются, внешние пакеты пропускаются.
- `getDependencies(file)` / `getDependents(file)` — прямые рёбра;
  `getTransitiveDependents(files)` — обратное транзитивное замыкание с
  защитой от циклов; `impact(files)` — `ImpactReport { changedFiles,
  directDependents, transitiveDependents, affectedFiles, repoMap }`.
- Связь с RepoMap: `build` строит `buildRepoMap(info)` и кладёт его в
  snapshot/impact report (`hash`/`text`).
- `tests/deps.test.ts`: 3 обязательных теста (`direct imports`,
  `transitive dependents`, `impact report`), включая Rust `mod/use` и цикл.

#### Тестирование
- `npm test` → 246/246 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 6.2; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Как и `SymbolIndex`, `DependencyGraph` пока библиотечный: подключение
  к `Agent.run()`/trace — потребители 6.3–6.5 и Stage 6 Review.

#### Следующий шаг
- Stage 6.3 Test-to-Source Map (`feat/stage6-test-map`).

### 6.3 Test-to-Source Map — done (2026-12-17)

#### Что сделано
- `src/intelligence/test-map.ts`: `createTestToSourceMap()` возвращает
  `TestToSourceMap { build, getSources, getTests, getCargoPackage,
  cargoTestCommand }`; snapshot — `testFiles`, `testToSource`,
  `sourceToTests`, `packages`.
- `build(input)` принимает путь workspace или `WorkspaceInfo`; тестовые
  файлы — scanner `isTest` плюс Rust-файлы с `#[cfg(test)]`/`#[test]`
  (inline-тесты мапятся на себя). Тест→источник: относительные импорты через
  `createDependencyGraph()` (6.2), совпадение имени/stem (`foo.test.ts`/
  `foo.spec.ts`/`foo_test.rs` → `foo.ts`/`foo.rs`), плюс lcov-файлы
  (`lcov.info`) с `TN:`/`SF:` парами, если покрытие присутствует.
- Cargo `-p` mapping: парсит `[package] name` из `Cargo.toml` в
  `info.manifests`, выбирает ближайший пакет по префиксу каталога;
  `getCargoPackage(file)` → имя пакета, `cargoTestCommand(file)` →
  `cargo test -p <name>`.
- `tests/test-map.test.ts`: 2 обязательных теста (`maps test to source`,
  `cargo -p mapping`).

#### Тестирование
- `npm test` → 248/248 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 6.3; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Как и SymbolIndex/DependencyGraph, `TestToSourceMap` пока
  библиотечный: подключение к `Agent.run()`/trace — потребители 6.4–6.5 и
  Stage 6 Review.

#### Следующий шаг
- Stage 6.4 Rust Analyzer / LSP (`feat/stage6-lsp`).

### 6.4 Rust Analyzer / LSP — done (2026-12-17)

#### Что сделано
- `src/intelligence/lsp.ts`: `createLspProvider()` / `createLspProviderFromConfig()`
  возвращают `LspProvider { start, isAvailable, request, definition, references,
  hover, diagnostics, documentSymbol, findSymbol, dispose }`. Один провайдер
  (один сервер) на workspace через реестр по `workspaceRoot`.
- Read-only: публичные запросы разрешены только для `textDocument/definition`,
  `textDocument/references`, `textDocument/hover`, `textDocument/diagnostic`,
  `textDocument/documentSymbol` (`READ_ONLY_LSP_METHODS`,
  `isReadOnlyLspMethod`); `rename`/`workspace/applyEdit`/`executeCommand`
  отклоняются до отправки. В `initialize` выставлено `workspace.applyEdit=false`
  и `workspaceEdit.documentChanges=false`; server-initiated запросы (включая
  `workspace/applyEdit`) получают JSON-RPC error `-32601`, файлы не меняются.
- Fallback: при `lspEnabled=false`, отсутствии бинаря/сбое initialize/ошибке
  запроса или для не-Rust файлов методы используют `SymbolIndex` (6.1), не
  падая; `diagnostics` → `[]`. LSP first для Rust (`*.rs`), TS — позже.
- Конфиг `src/config.ts`: `DEEPFORGE_INTELLIGENCE_ENABLED` (true),
  `DEEPFORGE_INTELLIGENCE_LSP_ENABLED` (false); `.env.example` обновлён.
- `tests/lsp.test.ts`: 4 теста — `fallback when unavailable`,
  `read-only methods only`, `no workspace edit`, `intelligence config defaults
  and env override`.

#### Тестирование
- `npm test` → 252/252 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit-приёмки 6.4; live-бенчмарк не
  запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Как и SymbolIndex/DependencyGraph/TestToSourceMap, `LspProvider` пока
  библиотечный: подключение к `Agent.run()`/trace `symbolQuery` — потребитель
  6.5 (Tool Selector) и Stage 6 Review. TS language server не подключён
  (Rust first по плану).

#### Следующий шаг
- Stage 6.5 Tool Selector + Re-read Check (`feat/stage6-tool-selector`).

### 6.5 Tool Selector + Re-read Check — done (2026-12-17)

#### Что сделано
- `src/intelligence/tool-selector.ts`: `createToolSelector({ fileCache?, symbolIndex?,
  maxSymbolLines? })` → `ToolSelector { shouldReread, select, canAutoRetry }`.
  `shouldReread(path, hash)` возвращает `false` для неизменённого файла из
  session-кэша 3.7 (чтение блокируется) и `true` для нового/изменённого hash.
  `select()` выбирает самый узкий достаточный инструмент: `list_files` для
  директории, `search_text` для запроса, `read_file` с `offset/limit` по
  индексу символов (символ важнее полного файла), `summary` для неизменённого
  кэша/явного запроса саммари, иначе `full`. Side-effecting инструменты
  (`canAutoRetry` = false) никогда не авто-повторяются.
- `src/intelligence/symbols.ts`: добавлен `SymbolIndex.list()` (обратно
  совместимо) для саммари по символам файла.
- `src/runtime/agent.ts`: `read_file` с необязательным `symbol` сужается
  селектором до диапазона из Symbol Index (ленивая сборка индекса, fallback
  на полный файл), эмитится trace `symbolQuery`; cache-hit проверяется через
  `shouldReread`, trace `file.cache_hit` получает `blocked: true` и
  `decision: "shouldReread"`.
- `src/tools/fs-tools.ts`: необязательный параметр `symbol` у `read_file`.
- `tests/tool-selector.test.ts`: 3 теста — `shouldReread blocks unchanged`
  (+ интеграция `Agent.run()`/trace), `selects narrowest sufficient`,
  `uses symbol over full file when possible` (+ `symbolQuery` trace).

#### Тестирование
- `npm test` → 255/255 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 6.5;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Symbol-scoped read ограничен определением символа и `maxSymbolLines`
  (80 строк), без вычисления точной границы тела символа; символ ищется
  только в языке, поддержанном Symbol Index (Rust/TS).

#### Следующий шаг
- S6-REVIEW Stage 6 Review (`docs/stage6-review`).

### S6-REVIEW Stage 6 Review — BLOCKED (2026-12-17)

#### Что сделано
- Владелец выбрал вариант A: зафиксировать пункт как BLOCKED без live-прогонов
  сверх предохранителя 10M токенов.
- Создан отчёт-заглушка `benchmarks/reviews/stage-6/REPORT.md` с фактическими
  причинами блокера (без выдуманных метрик/verdict); эскалация и resolution —
  в `docs/questions/S6-REVIEW.md`.
- Указатель `STAGE6-TASKS.md:69` удалён из `STATUS-P1.md`.

#### Тестирование
- `npm test` → 255/255 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — см. гейт ветки.

#### Live-прогон
- Не выполнялся: общий предохранитель 10M токенов исчерпан (≈9.7M) без
  отдельного бюджета на S6-REVIEW; дополнительно pre-registered гейты Stage 6
  требуют ADR до прогонов (`<stage5`/`<=budget` не поддерживаются движком,
  метрики `toolCallsToRootCause`/`indexTime` отсутствуют, baseline не
  определён). Stage 6 не принят по L3.

#### Открытые вопросы / блокеры
- Блокер: дополнительный live-бюджет (свежий baseline N=2 + candidate N=3,
  ориентировочно ≈16–18M токенов), ADR по формулам/порогам/baseline Stage 6 и
  исправление `gates.json`/экстрактора метрик; формальный
  `benchmarks/reviews/stage-6/probes.json` (L2, без токенов).

#### Следующий шаг
- Stage 7.1 по `STATUS-P1.md` (`feat/stage7-...`) — по указателю очереди.

## Stage 7 progress

### 7.1 Project/Error Memory — done (2026-12-17)

#### Что сделано
- `src/memory/project.ts`: `ProjectMemory` + `.deepforge/memory.json`
  (atomic tmp+rename, corrupt → empty); `recordVerifiedFactsInMemory` берёт
  только `TaskState.verifiedFacts`, чей `evidenceId` есть в `Evidence`
  (гипотезы `openHypotheses` игнорируются, dangling/пустой evidence
  отклоняется); `applyDecay` — `confidence *= 0.95` за полный период
  неиспользования (24ч по умолчанию); `containsSecret` блокирует запись
  ключей/токенов/паролей (`sk-...`, `*_API_KEY=...`, `Bearer ...`, PEM).
- `src/memory/error.ts`: `ErrorMemory` + `errorSignature` (нормализация
  путей/чисел/времени/hex), `remember`/`rememberFailedAttempts`/
  `lookup`/`list`; `failedAttempts.reason→lesson` сохраняется как
  error signature→fix, `lookup` возвращает fix и обновляет использование,
  confidence также затухает за период неиспользования.
- `src/runtime/agent.ts`: при `memory.enabled` синхронизирует verifiedFacts
  и failedAttempts в память на старте и после tool calls; инжектит
  memory-блок в сообщения и эмитит `memory.retrieval`; при ошибке tool
  ищет известный fix и добавляет `Known fix for this error: ...` в
  tool-сообщение до следующей попытки.
- `src/config.ts`: `DEEPFORGE_MEMORY_ENABLED` (true) → `config.memory`;
  `.env.example` и `src/cli.ts` обновлены.
- `tests/memory.test.ts`: 7 тестов — 5 обязательных имён (`stores only
  verified facts`, `rejects hypothesis without evidence`, `decay reduces
  confidence`, `error lookup prevents repeat`, `no secrets in memory`),
  интеграция `Agent.run()` (sync + `memory.retrieval`) и config env.

#### Тестирование
- `npm test` → 262/262 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 7.1;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Память подключается per-session через `config.memory`; межсессионный
  файл `.deepforge/memory.json` общий на workspace; error fix в той же
  сессии подхватывается после записи `failedAttempts` (контроллер или
  `update_task_state`). Search/relevance-ранжирование и TTL-кэш — 7.2–7.4.

#### Следующий шаг
- 7.2 Multi-level Cache + Invalidation (`feat/stage7-cache`).

### 7.2 Multi-level Cache + Invalidation — done (2026-12-17)

#### Что сделано
- `src/memory/cache.ts`: `MultiLevelCache` с уровнями `file`, `tool`, `context`;
  `get(level,key,hash)` проверяет hash первым (изменённый hash = miss и
  удаление stale-записи), затем TTL (`DEEPFORGE_CACHE_TTL_MS`); `set`,
  `invalidate(level,key?)`, `clear`, `stats()` (hits/misses/sets/evictions/
  invalidations по уровням); `isCacheableTool` пропускает только `read`
  (write/execute/network/destructive и `update_task_state` не кэшируются).
- `src/runtime/agent.ts`: при `cache.enabled` кэширует `read_file` (уровень
  `file`, hash содержимого файла), read-only tool results (уровень `tool`,
  fingerprint workspace без `.deepforge/`) и context pack (уровень
  `context`, hash repo-map); попадания эмитят trace `cache.hit`; успешные
  write/execute/network/destructive инвалидируют `file`/`tool`; доступны
  `getCacheStats()`.
- `src/config.ts`: `DEEPFORGE_CACHE_ENABLED` (true),
  `DEEPFORGE_CACHE_TTL_MS` (3600000) → `config.cache`; `.env.example` и
  `src/cli.ts` обновлены.
- `tests/cache.test.ts`: 6 тестов — обязательные имена (`invalidate on hash
  change`, `never caches writes`, `stale cache must miss after edit`,
  `stats collected`) + TTL и config env.

#### Тестирование
- `npm test` → 268/268 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 7.2;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Кэш in-memory в пределах экземпляра `Agent` (без записи на диск);
  между процессами не сохраняется — персистентность и оптимизация позже
  (7.3–7.4). Ключи/значения не содержат секретов: sensitive paths
  исключены из cache lookup.

#### Следующий шаг
- 7.3 Prompt Prefix + Provider Cache Analytics (`feat/stage7-prefix`).

### 7.3 Prompt Prefix + Provider Cache Analytics — done (2026-12-17)

#### Что сделано
- `src/memory/prefix.ts`: `buildPromptPrefix` строит детерминированный
  префикс в порядке L0 → L1 → L2 (L2 опционален), без timestamps/random IDs;
  hash — только диагностический (ADR-004). `ProviderCacheAnalytics`
  аккумулирует только provider-reported `promptTokens`/`cachedPromptTokens`
  (`cacheHitRate` — null, пока cached-поле не reportнуто); локальный hash
  не считается cache hit.
- `src/runtime/agent.ts`: при включённом context prefix строится из
  ContextPack (включая resume-pack) и эмитит trace `prefix.built` (layers,
  hash, chars); на каждый ответ провайдера `cache.analytics` пишет
  provider-reported cached tokens/hit rate с diagnostic `prefixHash`;
  доступны `getProviderCacheStats()` и `getPromptPrefix()`.
- Порядок: hash-first инвалидация context cache (7.2) выполняется до
  построения prefix из актуального pack.
- `tests/prefix.test.ts`: 4 теста — обязательные (`stable prefix ordering`,
  `no timestamps in prefix`, `analytics only from provider usage`) +
  интеграционный probe на `Agent.run()`.

#### Тестирование
- `npm test` → 272/272 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 7.3;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Аналитика in-memory в пределах экземпляра `Agent`; персистентность
  и оптимизация по трейсам — 7.4.

#### Следующий шаг
- 7.4 Cost Optimization (`feat/stage7-cost`).

### 7.4 Cost Optimization — done (2026-12-17)

#### Что сделано
- `src/memory/cost-optimizer.ts`: `analyzeTrace(events)` определяет присутствие
  слоёв по `context.built`/`context.compacted` и их реальное использование по
  событиям Stage 3–6 (`tool.called`, `taskstate.updated`, `symbolQuery`,
  `cache.hit`/`file.cache_hit`, `context.compacted`); `findRedundantCalls`
  находит повторные идентичные read-only вызовы (`callKey`) и их лишние
  `resultChars`; `optimizeContextPack(pack, events)` удаляет только
  trace-unused слои `L2`/`L4`, сохраняя L0/L1 и несущие recall-якоря L3/L5
  (компакция по-прежнему валидирует anchors fail-closed). Без наблюдения
  контекста в трейсе pack не меняется.
- `src/runtime/agent.ts`: при старте сессии читается существующий трейс
  (`readTrace`), оптимизированный pack используется для initial и resume
  context (включая `prefix.built`), доступен `getCostAnalysis()`;
  `src/context/resume.ts` получил опциональный `transformPack`.
- `tests/cost-optimizer.test.ts`: 5 тестов — обязательный
  `removes unused layers without recall loss`, сохранение использованных
  слоёв, no-op без трейса, поиск избыточных read-only вызовов и integration
  probe на `Agent.run(resume=true)` (repo map удаляется, recall-маркер
  компакции остаётся).

#### Тестирование
- `npm test` → 277/277 pass.
- `npm run typecheck` → зелёный; `npm run build` → зелёный.

#### Live-прогон
- Не выполнялся: не требуется для unit/integration-приёмки 7.4;
  live-бенчмарк не запускался, токены не расходовались.

#### Открытые вопросы / блокеры
- Нет. Оптимизация применяется по трейсу предыдущих запусков той же сессии
  (resume); в первом запуске трейса ещё нет, поэтому pack не меняется.
  Redundant-вызовы пока диагностируются, исполнение уже покрыто кэшем 7.2
  и loop guard.

#### Следующий шаг
- S7-REVIEW Stage 7 Review (`docs/stage7-review`) по протоколу приёмки.

### S7-REVIEW Stage 7 Review — BLOCKED (2026-12-17)

#### Что сделано
- Владелец выбрал вариант A: зафиксировать пункт как BLOCKED без live-прогонов
  сверх предохранителя 10M токенов.
- Создан отчёт-заглушка `benchmarks/reviews/stage-7/REPORT.md` с фактическими
  причинами блокера (без выдуманных метрик/verdict); эскалация и resolution —
  в `docs/questions/S7-REVIEW.md`.
- Указатель `STAGE7-TASKS.md:59` удалён из `STATUS-P1.md`.

#### Тестирование
- `npm test` → 277/277 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — зелёные.

#### Live-прогон
- Не выполнялся: общий предохранитель 10M токенов исчерпан (≈9.7M) без
  отдельного бюджета на S7-REVIEW; дополнительно pre-registered гейты Stage 7
  требуют ADR до прогонов (`recall: "10/10"` и `overheadReclaimed: true`
  невычислимы, baseline не определён). Stage 7 не принят по L3.

#### Открытые вопросы / блокеры
- Блокер: дополнительный live-бюджет (свежий baseline N=2 + candidate N=3,
  ориентировочно ≈15–18M токенов), ADR по формулам recall-якорей и
  `overheadReclaimed`, исправление `gates.json`/экстрактора метрик, выбор
  baseline Stage 7; формальный `benchmarks/reviews/stage-7/probes.json`
  (L2, без токенов) и тест на отсутствие секретов в project cache.

#### Следующий шаг
- F.1 по `STATUS-P1.md`.

### F.1 Полный бенчмарк — BLOCKED (2026-12-17)

#### Что сделано
- Владелец выбрал вариант A: зафиксировать F.1 как BLOCKED без live-прогонов
  сверх предохранителя 10M токенов; `benchmarks/final/REPORT.md` не создавался
  (фактических метрик по S3/S4/S6/S7 нет, выдумывать запрещено).
- Эскалация и resolution — в `docs/questions/F.1.md`; указатель
  `PHASE-F-TASKS.md:16` удалён из `STATUS-P1.md`.

#### Тестирование
- `npm test` → 277/277 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — зелёные.

#### Live-прогон
- Не выполнялся: зависимости F.1 не закрыты (S3/S4/S6/S7-REVIEW BLOCKED,
  S5-REVIEW FAIL), candidate-прогонов для S3/S4/S6/S7 нет; остаток общего
  предохранителя ≈0.3M/10M при потребности ≈40M+ токенов.

#### Открытые вопросы / блокеры
- Блокер: отдельный live-бюджет и ADR по гейтам S6/S7, решение по S5-REVIEW;
  F.2/F.3 зависят от F.1 и не начаты.

#### Следующий шаг
- F.2 по `STATUS-P1.md` — только после отдельного решения владельца по
  блокеру F.1 (или отдельная задача на бюджет/ADR).

### F.2 Финальная документация — BLOCKED (2026-12-17)

#### Что сделано
- Владелец не ответил в неинтерактивном прогоне; применён первый/рекомендованный
  вариант A: зафиксировать F.2 как BLOCKED вслед за F.1 без синхронизации
  документации и без выдуманных итоговых метрик (`benchmarks/final/REPORT.md`
  отсутствует).
- Эскалация и resolution — в `docs/questions/F.2.md`; указатель
  `PHASE-F-TASKS.md:26` удалён из `STATUS-P1.md`.
- Пункт `3.5 Repository Map` из метки сессии уже реализован и слит ранее
  (`src/context/repo-map.ts`, `tests/repo-map.test.ts`).

#### Тестирование
- `npm test` → 277/277 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — зелёные.

#### Live-прогон
- Не выполнялся: не требуется для документационного BLOCKED-пункта.

#### Открытые вопросы / блокеры
- Блокер: отдельный live-бюджет и ADR по гейтам S6/S7, решение по S5-REVIEW;
  F.3 зависит от F.1/F.2 и не начат.

#### Следующий шаг
- F.3 по `STATUS-P1.md` — только после отдельного решения владельца по
  блокеру F.1 (бюджет/ADR/S5-REVIEW).

### F.3 Релиз — BLOCKED (2026-12-17)

#### Что сделано
- Владелец не ответил в неинтерактивном прогоне; применён первый/рекомендованный
  вариант A: зафиксировать F.3 как BLOCKED вслед за F.1/F.2. Тег `v0.3.0` не
  создавался и не пушился; финальный гейт не заявлялся (нет фактических
  метрик, `benchmarks/final/REPORT.md` отсутствует).
- Эскалация и resolution — в `docs/questions/F.3.md`; указатель
  `PHASE-F-TASKS.md:35` удалён из `STATUS-P1.md` (очередь сессии S2 исчерпана).
- Пункт `3.5 Repository Map` из метки сессии уже реализован и слит ранее
  (`src/context/repo-map.ts`, `tests/repo-map.test.ts`).

#### Тестирование
- `npm test` → 277/277 pass (изменения только документационные);
  `npm run typecheck` и `npm run build` — зелёные.

#### Live-прогон
- Не выполнялся: не требуется для документационного BLOCKED-пункта; общий
  предохранитель live-расхода ≈9.7M/10M.

#### Открытые вопросы / блокеры
- Блокер: отдельный live-бюджет и ADR по гейтам S6/S7, решение по S5-REVIEW;
  F.1/F.2 BLOCKED, F.3 не может выполнить Done when (финальный гейт + тег без
  фактических данных).

#### Следующий шаг
- Отдельное решение владельца: live-бюджет, ADR по гейтам S6/S7, судьба
  S5-REVIEW; затем F.1 → F.2 → F.3.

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
12. Benchmark runner sets a fallback `DEEPFORGE_BUDGET_TOKENS=999999999`
    neutralizer when a task JSON lacks `maxTokens` (all current tasks define
    `maxTokens`); `DEEPFORGE_BUDGET_REQUESTS` channel now exists in config,
    runner cleanup remains separate.
13. Historical baseline `v0.2.0-stage2/run-2` has no `*.bench-events.jsonl`
    (lost before fix) — regenerating requires a re-run. Fixed during
    S5-REVIEW: `scripts/benchmark.ts` now persists `*.trace.jsonl`,
    `*.transcript.jsonl`, `*.bench-events.jsonl` for every task and cleans up
    the temp workspace after each task.

Fixed during 3.9 (not known issues): `mutatingToolUsed` is persisted in
RuntimeState (verification snapshot is no longer skipped after resume);
unconfirmed side effects from an interrupted session surface as a user message
and are not auto-retried.

Fixed during 3.8 (not known issues): deterministic truncation replaced by
structured compaction; silent `chosen<0` branch removed (all compactions are
marked and anchor-validated).

Fixed during 3.2 (not known issues): missing provider `usage` treated as 0
(now unknown, `requestsWithoutUsage`); `maxRequests` not configurable
(`DEEPFORGE_BUDGET_REQUESTS`); USD budget without price schedule fail-open
in doctor (now fail-closed, opt-out warns + `budget.cost_unknown`).

Fixed during 0.3.1/0.4-prep (not known issues): clone-URL host duplication
(`resolveCloneUrl()`), child cwd vs tsx-entry (`cwd: repoRoot`), vacuous
acceptance checks on hard tasks (proof/guard roles + non-vacuity invariant),
no-activity runs counted as success (activity invariant → `status:"error"`).

Fixed during 0.3.2 (not known issues): metrics extractor ignored the flat
`tool_calls` transcript format (filesRead/filesModified/testRuns/reReadRatio
were always 0; golden test on a real artifact now guards it); git/check/agent
command timeouts too small for external repos (BENCH_GIT_TIMEOUT_MS,
params.timeoutMs, DEEPFORGE_MAX_COMMAND_SECONDS); workspace-prep failure
killed the whole suite (per-task error result, report always written);
agent patch and hard-task transcripts were not persisted as evidence;
kill-resume `wait()` race after `kill()` (exit listener attached at spawn).


## Stage 5 fix — P1 measurement and harness (2026-12-17)

Ветка `fix/s5-measurement-and-harness`. PR в `main` (`--no-ff`).

### Что сделано
- `src/benchmark/runner.ts`: фиксированный workspace для external-задач из
  `BENCH_WS_<TASKID>`; перед прогоном `git checkout <pinnedSHA>`,
  `git checkout -- .`, `git clean -fdx`; после прогона каталог не удаляется
  (сброс git в `scripts/benchmark.ts`). Без переменной — temp-каталог.
- Проброс окружения сборки (`CARGO_TARGET_DIR`, `BENCH_*`, ...) из `.env`
  (`dotenv/config` в `scripts/benchmark.ts`) в дочерний процесс агента и в
  acceptance-checks (`runShell`/`runAcceptanceCheck` принимают env).
- `src/benchmark/acceptance.ts`: шумовая полоса по всем дельта-таргетам
  (дельта внутри шума не FAIL; явный `beyond noise` сохраняет строгую
  семантику), `noise = max−min` по baseline-прогонам, категория
  `observational` не влияет на verdict.
- `src/benchmark/metrics.ts`: новая формула `noProgressTokenShare` (доля
  prompt-токенов ходов без нового элемента TaskState: inspectedFile с
  изменившимся hash, verifiedFact, смена статуса плана, изменение testResult,
  изменение diff) и новая формула `falseInterventions` (прогресс в окне
  `[t−w, t]` или `[t, t+w]`, `w = maxStepsWithoutProgress`).
- `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED` (дефолт `true`): observe-only режим
  детектора без вмешательства контроллера; `--controller on|off` в benchmark CLI.
- `benchmarks/gates.json`: плейсхолдеры заменены числовыми выражениями,
  `noProgressTokenShareDelta` переведена в `observational`; N
  `baselineRunsPerTask=3`, `candidateRunsPerTask=5`, `runsPerTask=5`.
- `docs/DECISIONS.md`: ADR-013 подтверждён на месте, добавлен ADR-014.

### Тестирование
- `npm test` → 284/284 pass (новые: fixed workspace ×3, build env child+checks,
  delta inside noise is not a FAIL, observe-only, falseIntervention far from
  progress; обновлены ADR-013 metric test и config env test).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.
- Офлайн-пересчёт `noProgressTokenShare` по сохранённым артефактам baseline:
  mean run-1 0.4632, run-2 0.4876 (старая формула: 0.6161 / 0.5702); пол
  объясняется прежним учётом prompt+completion и узким набором сигналов.

### Live-прогон
Не выполнялся: P1 — 0 токенов.

### Открытые вопросы / блокеры
Нет.

### Следующий шаг
P2 — офлайн-диагностика сохранённых трейсов (`docs/s5-diagnosis`).


## Stage 5 fix — P2 офлайн-диагностика (2026-12-17)

Ветка docs/s5-diagnosis. Добавлен enchmarks/reviews/stage-5/diagnosis.md:
таблица всех 170 loop.detected (candidate c1–c3 + baseline b1), точное
условие остановки hard-ext-01 (3/3: stalled по токенам на 2–3 ходу,
stop_stalled при stepsWithoutProgress=12=2×6, план пуст, бюджет 79–215k/2M),
гипотезы H1–H7 с доказательствами (H1 нет, H2 да, H3 да в части контекста,
H4 нет, H5 да, H6 нет, H7 да частично) и ранжированные причины. src/ и
gates.json не менялись. Live-прогон: не выполнялся (0 токенов).

### Следующий шаг
P3 — аблация «детектор без контроллера» (N=3, лимит 6M).


## Stage 5 fix — P3 аблация «детектор без контроллера» (2026-12-17)

Ветка `docs/s5-ablation`. Прогоны `s5-ablate-b1/b2/b3` (`--progress on
--controller off`): success 6/9, 6/9, 7/9 (median 6/9 = 0.667) против
baseline 7/9 и candidate с контроллером 5/9; total tokens 7 378 501
(2 617 434 + 2 344 289 + 2 416 778). Вывод: контроллер — главный источник
вреда (medium-02 0/3 → 3/3, hard-ext 0/3 → 1/3, Hard repeatedActions median
13 vs 23); ложные детекции (127/160 FP) — вход контроллера, поэтому P4
чинит оба, начиная с контроллера. Вывод и таблица — в
`benchmarks/reviews/stage-5/diagnosis.md` §5. Добавлен
`benchmarks/fixtures/lumen-known-red.txt` (pristine SHA, exit 101).
Владелец поднял лимит фазы до 30M (ADR-015); пороги `gates.json` не
менялись.

### Live-прогон
`npm run benchmark -- --all --progress on --controller off` × 3 → 7 378 501
токенов (в лимите 30M, ADR-015).

### Следующий шаг
P4 — фиксы Stage 5 (mock, 0 токенов), начиная с контроллера.


## Stage 5 fix — P4.1 stalled как последний шанс (2026-12-17)

Ветка ix/stage5-controller-stall (PR #24). NextActionController
(src/progress/controller.ts): stop_stalled только при одновременно:
лестница стратегий исчерпана (switch_tool → narrow_scope → record_lesson →
block_and_compact), stepsWithoutProgress >= 2 × window, план закрыт (нет
pending/in_progress; blocked с evidence/openQuestion/failedAttempt),
сделана принудительная компакция+replan и следующее окно пустое. Пока есть
pending-шаги плана и бюджет — не останавливается и не блокирует шаги.
Difficulty hard расширяет окно 6→12 (DEEPFORGE_TASK_DIFFICULTY,
проброс из benchmark runner; в in-process/CLI конфиг). Token-only порог
ProgressTracker.stalled больше не запускает раннюю остановку контроллера.
Тесты: 287/287 pass; stalls only after strategy ladder exhausted,
does not stall with pending plan steps and budget left,
hard difficulty uses wider no-progress window,
orces compaction and replan before stalling; обновлён env-тест конфига.
typecheck/build зелёные. Live: не выполнялся (0 токенов).


## Stage 5 fix — P4.2 гейт интервенций, cooldown, лимит, подавление FP (2026-12-17)

Ветка ix/stage5-intervention-gate (PR #25). NextActionController:
интервенция только при низком progressScore за окно (порог 0.1),
отсутствии прогресса в окне, детекции с >=2 независимыми сигналами
(LoopDetectionResult.signals), отсутствии нового file/fact/test/diff в
ходу; cooldown >=5 ходов; лимит 3 интервенции на прогон. LoopDetector:
list_files исключён из search-loop (давал ложные search_loop по
JSON-аргументам), search-loop по 0 новым файлам требует 0 найденных
матчей в обоих запросах, добавлены signals для всех типов; callKey/
checkToolCall учитывает реальное перекрытие диапазонов 
ead_file
(непересекающиеся диапазоны не блокируются как cosmetic drift); ABAB
исключает продуктивные пары read→search. Agent пробрасывает turn и
TaskState-дельту хода в гейт. Тесты: 295/295 pass; новые

o intervention when progress in window,

o intervention on a turn with new file fact or test,

espects cooldown, caps interventions per run,
distinct ranges are not parameter drift,
changed file re-read is not a loop,
productive read-search alternation not flagged. typecheck/build зелёные.
Live: не выполнялся (0 токенов).


## Stage 5 fix — P4.3 смена стратегии сохраняет знание (2026-12-17)

Ветка ix/stage5-strategy-knowledge (PR #26). NextActionController:
каждая стратегия (switch_tool/narrow_scope/record_lesson/block_and_compact)
возвращает ailedAttempt с lesson и сужением области; Agent
pplyControllerDecision добавляет failedAttempt/lesson, план и TaskState не
сбрасываются, inspectedFiles (включая ruled-out) сохраняются. После смены
стратегии Agent не перечитывает неизменённый inspected file: проверка hash +
session file-cache (3.7)/shouldReread (6.5), при совпадении хэша — cached
content/уведомление и trace ile.cache_hit blocked:true. Тесты: 298/298
pass (
ecords failed attempt with lesson,
strategy change preserves plan and inspected files,
locks re-read of unchanged inspected file after strategy change);
накопительные L2-пробы S3/S4 в общем прогоне зелёные (anchor 1–10,
false-completion, kill-resume). typecheck/build зелёные. Live: не выполнялся
(0 токенов).


## Stage 5 fix — P5 smoke: STOP (2026-12-17)

Один прогон s5-smoke (hard-ext-01, medium-02, small-01): 1 076 399 токенов.
hard-ext-01 PASS (40 ходов), medium-02 PASS (filesRead 14, repeatedActions 0),
small-01 FAIL (модель применила верный патч, затем сама сделала git stash
на 11-м ходу и откатила фикс; Stage 5 интервенций 0). По стоп-правилу P5
(«Провал → STOP, назад к P2/P4») P6 не запускался; блокер и варианты — в
docs/questions/S5-smoke.md, артефакты — enchmarks/reviews/stage-5/smoke/.


## Stage 5 fix — P5 smoke RESOLVED (2026-12-17)

Вариант A владельца: повторный полный smoke s5-smoke-2 — PASS 3/3
(hard-ext-01 40 ходов/959 030 tok; medium-02 filesRead 16/repActions 0;
small-01 completed success/0 интервенций). P5 суммарно 2 298 523 токенов
(≤3M). Артефакты enchmarks/reviews/stage-5/smoke-2/. P6 разрешён.


## Stage 5 fix — итерация 2 FAIL и фикс P4.3-reread (2026-12-17)

Итерация 2 P6 (enchmarks/reviews/stage-5-i2/REPORT.md): FAIL —
successRate 0.6667 < 0.7778 (6/9,6/9,5/9,7/9,6/9 против baseline
6/9,7/9,7/9), 
epeatedActionsHardReduction -0.2500; probes, wiring
(5 strategyChangeAfterLoop), veto (0), falseInterventions (1), observational
— PASS. Baseline N=3 8 155 734 токенов; candidate N=5 12 826 407 токенов.

Диагностика: (1) P4.3 guard после смены стратегии блокировал любое чтение
инспектированного файла, включая новый диапазон (hard-ext-01 c5:
command.go 1080/180 заблокирован после switch_tool на turn 2 — модель не
увидела вторую половину файла); (2) cache-hit неизменённого полного файла
возвращал прежний контент, который 
epeatedActions считал повтором
(hard-lumen 6–11 повторов, 5–7 file.cache_hit на прогон).

Ветка ix/stage5-reread-guard (PR #29): guard только для полного чтения
(shouldReread/file-cache 3.7), неизменённый inspected-файл возвращает
явный Not re-read notice (session/project cache hit) вместо повторного
контента; ranged-чтения других диапазонов разрешены. Тесты 299/299 pass
(+strategy change still allows reading a distinct range, обновлены
ожидания hit on unchanged hash и stale cache must miss after edit на
Not re-read при сохранении cache-hit trace/stats). typecheck/build зелёные.


## Stage 5 fix — итерация 3 FAIL / STOP (2026-12-17)

Итерация 3 P6 (enchmarks/reviews/stage-5-i3/REPORT.md): FAIL —
successRate 0.6667 < 0.7778 (candidate 6/9,5/9,6/9,7/9,7/9 против baseline
7/9,7/9,7/9), 
epeatedActionsHardReduction -0.6000; probes, wiring
(13 strategyChangeAfterLoop), veto 0, falseInterventions 1, observational —
PASS. Три итерации fix без PASS → по стоп-правилу STOP: P7 не запускался,
оформлены ADR-016 и docs/questions/S5-STOP.md (варианты A/B/C для
владельца). Артефакты итераций 2–3: enchmarks/reviews/stage-5-i2/,
enchmarks/reviews/stage-5-i3/, enchmarks/baselines/stage5-fix-i2/,
enchmarks/baselines/stage5-fix-i3/. Расход: P3 7 378 501 + P5 2 298 523 +
P6 i2 20 981 137 + P6 i3 20 762 455 = 51 420 616 токенов (P1/P2/P4 = 0).
gates.json/task JSON/промпты после P1 не менялись.

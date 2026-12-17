# DeepForge — Test Coverage Map

Назначение: какое поведение защищено от регрессий, какое нет. Основа для
baseline и приёмки. Тесты: node:test (`tsx --test tests/`), 272 total.

## tests/helpers.ts
- Не тестовый файл — инфраструктура: `tempWorkspace()`, `ScriptedProvider`
  (mock provider со снапшотами сообщений), `makeAgent()`, `fakeTool()`,
  `textResult()`, `toolCallResult()`.

## tests/provider/deepseek.test.ts (9 tests)
- Тестируемые src-модули: `src/provider/deepseek.ts` (`DeepSeekProvider`,
  `toApiMessage`, `ProviderError`).
- Защищённое поведение: сериализация tool_calls (type:function envelope),
  reasoning_content round-trip (только assistant), парсинг tool_calls/
  reasoning_content/usage/finish_reason из ответа, retry на 429, отсутствие
  retry на 400, отказ после max retries на 500, malformed JSON, ответ без
  assistant-сообщения.
- Не защищено: таймаут запроса, AbortSignal-отмена внутри provider,
  streaming (не реализован), malformed tool_call arguments от провайдера,
  сетевые ошибки (DNS/connection reset) отдельно от 5xx.

## tests/runtime/agent.test.ts (9 tests)
- Тестируемые src-модули: `src/runtime/agent.ts` (`Agent.run`).
- Защищённое поведение: completed по финальному тексту; tool-call round-trip
  (tool-сообщение с tool_call_id в следующем запросе); unknown tool → error
  tool message; invalid JSON args; schema-валидация аргументов; несколько
  tool_calls за ход → по tool-сообщению на каждый; maxTurns →
  max_turns_reached; provider failure → failed; deny через askUser →
  продолжение.
- Не защищено: structured compaction (покрыто `tests/compaction.test.ts`);
  **`checkBudget`** при absent
  costEstimator и `usage ?? 0`; onEvent-хук (эмитится, но не ассертится);
  verification snapshot (git diff в ответе); awaiting_approval;
  maxToolCallsPerTurn overflow-ветка.

## tests/runtime/hardening.test.ts (5 tests)
- Тестируемые src-модули: `agent.ts`, `session-store.ts` (`RuntimeState`).
- Защищённое поведение: corrupt `.state.json` → fail-safe stop без запроса к
  модели и без перезаписи файла; накопление budget totals через resume;
  накопление repeat counters через resume; reacquire lock после release;
  сохранение финального статуса.
- Не защищено: corrupt `.state.json` при отсутствующем файле vs schema-invalid
  (частично в store-тестах); atomicity snapshot-записи под нагрузкой.

## tests/runtime/loop-detection.test.ts (4 tests)
- Тестируемые src-модули: `agent.ts` (repeat-call детектор).
- Защищённое поведение: блокировка идентичных вызовов с идентичным результатом
  после лимита; персистентность счётчика через resume; сброс счётчика при
  изменившемся результате; независимость счётчиков между сессиями.
- Не защищено: здесь только persisted repeat-guard; семантика, повторное
  исследование, A-B-A-B и поисковые циклы покрыты `tests/loop-detection.test.ts` (5.2).

## tests/runtime/permissions.test.ts (7 tests)
- Тестируемые src-модули: `src/runtime/permissions.ts` (`PermissionGate`).
- Защищённое поведение: дефолтные политики по категориям; deny/allow;
  session-grant; per-tool override > category; `categoryFor` эскалация.
- Не защищено: не-TTY auto-deny в `askApproval` (cli.ts); `--yes`/DEEPFORGE_YES
  авто-allow; session-grant персистентность между процессами (сейчас in-memory).

## tests/storage/session-store.test.ts (8 tests)
- Тестируемые src-модули: `session-store.ts`, `session-lock.ts`.
- Защищённое поведение: append+read round-trip; corrupt JSONL lines
  пропускаются; RuntimeState персистится между store-инстансами;
  missing vs corrupt различение; session-id traversal отклоняется; lock
  блокирует повторный acquire; stale lock от мёртвого PID восстанавливается;
  usage/status события.
- Не защищено: lock race между двумя реальными процессами в unit-слое
  (покрыто `tests/process/`); повреждённый lock-файл (corrupt JSON);
  EPERM-ветка pidAlive; release чужого lock (token mismatch).

## tests/tools/tools.test.ts (12 tests)
- Тестируемые src-модули: `tools/index.ts`, `fs-tools.ts`, `write-tools.ts`,
  `command-tools.ts`, `paths.ts`, `schema.ts`.
- Защищённое поведение: list_files (игнор node_modules); read_file ranges;
  отказ на `.env`; search_text с file:line; path traversal/absolute path
  отклоняются; write_file создаёт parents; apply_patch old_text→new_text и
  отказ при отсутствии; run_command exit codes; classifyCommand
  destructive/network; schema-валидатор; isSensitivePath.
- Не защищено: `git_status`/`git_diff` (нет тестов); preview/backup write_file;
  timeout и output cap run_command; symlink-эскейп через realpath;
  truncation tool output; classifyCommand edge-cases.

## tests/usage/budget.test.ts (7 tests)
- Тестируемые src-модули: `usage/cost-ledger.ts`, `usage/report.ts`,
  `agent.ts` (budget path).
- Защищённое поведение: estimateCost uncached/cached/output split;
  undefined без price/tokens; maxCostUsd останавливает до следующего
  запроса; maxTotalTokens; maxRequests; summarizeUsage агрегация;
  cost unavailable без прайс-листа.
- Не защищено: price schedule с несколькими моделями/датами; live-прайс.

## tests/budget.test.ts (9 tests)
- Тестируемые src-модули: `src/runtime/agent.ts` (`getBudgetReport`,
  budget accounting, trace `budget.cost_unknown`/`budget.exceeded`),
  `src/config.ts` (`DEEPFORGE_BUDGET_REQUESTS`,
  `DEEPFORGE_REQUIRE_PRICE_FOR_USD`), `src/cli.ts` (doctor),
  `src/storage/session-store.ts` (персистентность totals).
- Защищённое поведение: без costEstimator стоимость = unknown (`costUsd: null`,
  `costTracking: "unknown"`, `costUnknown` в `.state.json`,
  `requestsWithoutCostEstimate++`); unknown cost не сравнивается с 0;
  token- и request-лимиты работают при unknown cost; `doctor` падает (exit 2)
  на USD-бюджете без прайса; явный opt-out даёт warning + exit 0;
  отсутствующий `usage` провайдера = unknown (запрос посчитан, estimator не
  вызывается, трейс `budget.cost_unknown` `missing_usage`); старый
  `.deepforge/config.json` читается (новые env опциональны, дефолты
  `requirePriceForUsd=true`, `maxRequests` отсутствует); форма
  `getBudgetReport()` и unknown cost в отчёте; `budget.exceeded` в трейсе.
- Не защищено: live-провайдер; opt-out warning в `runAgent` (только trace);
  runner-нейтрализатор бюджетов (known issue #12).

## tests/task-state.test.ts (10 tests)
- Тестируемые src-модули: `src/task/{types,store,updater}.ts`,
  `src/tools/task-state-tools.ts`, `src/tools/index.ts`,
  `src/runtime/agent.ts` (TaskState integration/auto-fill/corrupt fail-safe),
  `src/types.ts` (`ToolContext`).
- Защищённое поведение: round-trip TaskState+Evidence без потерь; реальный
  kill дочернего процесса и идентичная перезагрузка; атомарная запись
  tmp+rename (stale tmp не влияет); все evidenceIds критериев/плана/facts/
  testResults резолвятся, неизвестный evidenceId отклоняется; runtime
  автозаполняет `inspectedFiles` (+sha1 hash), `changedFiles` и `testResults`
  с Evidence(test); `update_task_state` отклоняет невалидные/лишние/
  механические операции (zod) и доступен из `Agent.run()`; corrupt
  task-state/evidence → fail-safe отказ без вызова провайдера; ни одна
  операция не удаляет evidence, verifiedFacts, ruled-out files и rejected
  гипотезы; трейс `taskstate.updated`, `plan.updated`, `evidence.added`.
- Не защищено: реконструкция TaskState из истории сообщений (3.8–3.10);
  контекстная сборка/исключение ruled-out из контекста (3.6, 3.8–3.10);
  live-провайдер.

## tests/scanner.test.ts (6 tests)
- Тестируемые src-модули: `src/context/scanner.ts` (`scanWorkspace`),
  `src/config.ts` (`scanner.*` env).
- Защищённое поведение: `.gitignore`/`.deepforgeignore` (negation, dir,
  glob), skip-каталоги; пропуск бинарных файлов (NUL); `large` по
  `largeFileBytes`; лимиты `maxFiles`/`maxDepth`/timeout (`truncated`),
  дефолты и env-переопределения `config.scanner`; Rust workspace
  (`Cargo.toml` + member манифесты, `.rs`→rust, `isTest`); инкрементальность:
  стабильный hash неизменённых, новый hash изменённых, переиспользование
  cache по size+mtimeMs.
- Не защищено: интеграция сканера в `Agent.run()` (3.6+);
  сложные gitignore-паттерны (negation внутри ignored-каталога, escaped
  пробелы); симлинки; параллельная модификация во время обхода.

## tests/repo-map.test.ts (3 tests)
- Тестируемые src-модули: `src/context/repo-map.ts` (`buildRepoMap`,
  `workspaceInputHash`).
- Защищённое поведение: карта содержит entry point, манифесты и статистику
  языков; оценка токенов (`chars/4`) не превышает лимит (2000 и tighter),
  хвост отбрасывается с маркером `...[truncated]`; сессионный кэш отдаёт
  `cached: true` при том же hash и инвалидируется при изменении файлов
  сканера.
- Не защищено: интеграция в контекст `Agent.run()` (3.6); эвристики entry
  points для нестандартных языков; очень длинные имена файлов/строки.

## tests/context-builder.test.ts (8 tests)
- Тестируемые src-модули: `src/context/{types,budgeter,builder}.ts`,
  `src/config.ts` (`context.*`), `src/runtime/agent.ts` (context wiring —
  `context.built`).
- Защищённое поведение: L0/L1 никогда не усекаются даже при превышении
  бюджета (warning); `totalEstimatedTokens` и слои укладываются в
  `DEEPFORGE_CONTEXT_MAX_TOKENS` / layer budgets; `dropped[]` сообщает об
  усечении/отбрасывании; усечение внутри слоя помечается
  `...[truncated]`; приоритет L3>L2>L4>L5 (L5 отбрасывается первым);
  `formatAsMessages` даёт валидный массив (system/user/assistant+tool
  pairing, orphan tool и незавершённые tool_calls вычищаются); `Agent.run()`
  эмитит `context.built` с размерами слоёв и dropped; env контекста
  парсятся с дефолтами.
- Не защищено: пересборка контекста на каждом ходу, интеграция L4 recent
  из живой истории; структурная компакция покрыта `tests/compaction.test.ts`.

## tests/file-cache.test.ts (3 tests)
- Тестируемые src-модули: `src/context/file-cache.ts` (`FileCache`,
  `hashContent`), `src/runtime/agent.ts` (read_file dispatch, инвалидация
  write/patch, `file.cache_hit`).
- Защищённое поведение: повторное чтение неизменённого файла отдаётся из
  кэша и эмитит `file.cache_hit` (с `progress: false`), контент совпадает;
  `write_file` инвалидирует запись и следующее чтение — miss; изменение
  файла на диске меняет hash и даёт miss; `FileCache.get` сверяет hash.
- Не защищено: ranged-чтения (`offset`/`limit`) и `list_files`/`search_text`
  не кэшируются; инвалидация при внешних изменениях через `run_command`;
  межпроцессный resume (кэш session-only, in-memory); потребитель
  «не прогресс» — детектор 5.1/5.2.

## tests/compaction.test.ts (17 tests)
- Тестируемые src-модули: `src/context/compaction.ts` (`compactHistory`,
  `estimateHistoryTokens`, `reconcileTaskState`), `src/runtime/agent.ts`
  (триггеры по порогу, resume, `forceCompaction`, замена истории
  ContextPack), `src/config.ts` (`DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD`),
  `benchmarks/compaction-recall/sessions.json`.
- Защищённое поведение: превышение порога токенов вызывает компакцию,
  `context.compacted` эмитится с `dropped[]` и `messagesBefore/After`;
  fail-closed anchor-валидация возвращает исходные сообщения и эмитит
  `applied:false`/`error`; извлечение решений/гипотез/inspected/failed из
  истории через Updater; resume-триггер принудительно компактит даже ниже
  порога; парсинг порога из env; матрица 10 синтетических сессий — каждый
  якорь (решение, rejected hypothesis + reason, test result, changed file,
  lesson) присутствует и в TaskState, и в собранном контексте; reconciliation
  TaskState vs последние 20 сообщений возвращает и логирует `state_only`/
  `message_only` расхождения в `context.compacted`; forced compaction hook
  (ниже порога, `reason:"manual"`).
- Не защищено: реальная регенерация L5 моделью (сейчас детерминированная
  выжимка TaskState); live-прогоны компакции (Stage Review).

## tests/resume.test.ts (6 tests)
- Тестируемые src-модули: `src/context/resume.ts` (`buildResumeContext`,
  `detectPlanMismatch`, `markUnconfirmedIntents`, `hashIntentArgs`),
  `src/storage/session-store.ts` (`mutatingToolUsed`, `pendingIntents`),
  `src/runtime/agent.ts` (resume wiring, write-ahead `tool.intent`,
  ruled-out read guard).
- Защищённое поведение: kill на 50% → resume без повторного чтения (ContextPack
  из TaskState+Evidence первым user-сообщением после system, файл из
  inspectedFiles в контексте, read_file не вызывается повторно);
  `mutatingToolUsed` персистится, `tool.intent` пишется до исполнения и
  переводится в `finished`, старые state-файлы получают дефолты
  `false`/`[]`; started-без-finished intent при resume не повторяется
  автоматически, помечается `unconfirmed` и попадает в user-сообщение о
  неподтверждённых сайд-эффектах; расхождение `nextAction` с планом пишет
  `resume.mismatch`; ruled-out файл с неизменённым hash не перечитывается
  (возвращает finding), а изменённый — читается заново.
- Не защищено: реальный SIGKILL посреди многошагового non-read вызова (сценарий
  воспроизведён через сохранённый RuntimeState + transcript); одновременные
  resume двух процессов (lock остаётся на уровне сессии); автоматическое
  сопоставление свободного текста `nextAction` с планом сверх подстрочного
  совпадения.

## tests/diff-inspector.test.ts (4 tests)
- Тестируемые src-модули: `src/quality/diff-inspector.ts` (`inspectDiff`,
  `diffEvidence`).
- Защищённое поведение: детект unstaged и staged изменений с insertions/
  deletions и summary; `outOfScope`/`inScope` при сверке с `changedFiles` и
  path-токенами `plan`; флаги suspicious для правок ≥500 строк (medium) и
  forbidden paths `.env` (high); парсинг `--unified=0` hunks (диапазоны,
  added/removed, header); Evidence типа `diff` с детерминированным id.
- Не защищено: untracked-файлы (не входят в `git diff` без `add`), бинарные
  файлы без `+++`-строк с нестандартными путями, rename detection, вызов из
  `Agent.run()` (подключение в 4.5).

## tests/process/process.test.ts (6 tests)
- Тестируемые src-модули: `cli.ts`, `sdk.ts` (`spawnDeepforge`),
  `session-lock.ts` — через реальные дочерние процессы и mock HTTP-сервер.
- Защищённое поведение: два параллельных процесса/две сессии/два workspace
  изолированы; второй процесс на тот же session id → exit 3; SIGKILL mid-run
  → stale lock recovery → resume завершается; `stop()` → процесс
  завершается, сессия resume-ится; JSONL event log (session_started,
  task_started, tool_activity, task_completed, session_finished);
  headless env-режим (DEEPFORGE_TASK без CLI-аргументов).
- Не защищено: SIGINT-graceful path на POSIX (здесь Windows);
  одновременный stale-recovery двух процессов; PID-reuse сценарий;
  stdout/stderr содержимое детально (только exit codes и файлы).

## tests/benchmark.test.ts (34 tests)
- Тестируемые src-модули: `src/benchmark/task-schema.ts`, `runner.ts`,
  `metrics.ts`, `report.ts`.
- Защищённое поведение: валидация схемы задач (9 задач + отказ невалидным);
  known-good/known-bad патчи (калибровка acceptance checks); метрики из
  синтетического трейса; детерминированная fixture-изоляция; `falseCompletion`;
  `reReadRatio`; `cwd: repoRoot` независимо от `dist`; activity invariant
  (нет артефактов / 0 запросов → `status:"error"`); невакуумность задач;
  guard ≠ proof; manual-gated; инъекция verify-файлов и очистка до агента;
  patch-снимок до post-инъекции; `resolveCloneUrl` (7 форм); запись JSON+MD;
  плоский и nested `tool_calls`; golden-counts по реальному run-1
  `hard-resume-01`; `repeatedActions` по (name,args,result); различение
  TIMEOUT и exit code; timeout из `params`; изоляция ошибки подготовки
  workspace (`error`-результат, отчёт пишется); kill boundary и actual count;
  ADR-013 `noProgressTokenShare` из транскрипта/`bench-events.jsonl` и
  `falseInterventions` из trace успешного прогона.
- Не защищено: live-провайдер (только mock/ручные прогоны), реальные
  внешние репозитории в CI, сетевые ретраи git, полная семантика
  `reReadRatio` при разных границах kill.

## tests/trace.test.ts (6 tests)
- Тестируемые src-модули: `src/observability/{events,trace}.ts`,
  `src/storage/session-store.ts` (`sessionPath`), `src/runtime/agent.ts`
  (trace-wiring), `src/config.ts` (`trace.enabled`), `scripts/trace-view.ts`
  (общая логика `reconstructContextDecisions`/`formatTraceView`).
- Защищённое поведение: событие `tool.called` на каждый tool call (callId,
  name, sessionId); валидный JSONL (`ts/sessionId/type/payload`); transcript
  не меняется (типы событий совпадают с прогоном без трейса, следов
  `tool.called`/`context.compacted` в нём нет); `context.compacted`
  с `dropped[]`/`kept` реконструируется trace-view; `context.built` (форма
  3.6) даёт layers + dropped; трейс пишется в `<id>.trace.jsonl` и
  отключается флагом; `DEEPFORGE_TRACE_ENABLED` дефолт true, `false`
  выключает.
- Не защищено: live-прогон с реальным провайдером; конкурентные записи
  трейса из двух процессов (lock остаётся на уровне сессии).

## tests/benchmark-lock.test.ts (2 tests)
- Тестируемые src-модули: `src/benchmark/run-lock.ts`.
- Защищённое поведение: второй benchmark при удерживаемом `benchmark.lock`
  отклоняется (`BenchmarkLockError`, тег владельца в сообщении); освобождение
  lock разрешает следующий запуск; stale-lock от мёртвого PID перехватывается.
- Не защищено: конкурентные гонки stale-recovery двух процессов; сбои записи
  lock-файла на уровне ФС.

## tests/acceptance.test.ts (7 tests)
- Тестируемые src-модули: `src/benchmark/acceptance.ts`, `scripts/acceptance.ts`.
- Защищённое поведение: PASS при всех гейтах stage 3 (probes/targets/guards/
  wiring/veto) и запись `REPORT.md`; per-task veto (задача решалась на
  baseline и перестала); медиана N=3 и провал дельты внутри шумовой полосы
  (`repeatedActionsDelta: "<0 beyond noise"`); wiring-гейт при отсутствующем
  событии в трейсах; guard ловит metric gaming (цель по токенам улучшена,
  но successRate упал); probes Max/boolean/missing; derived wiring
  `strategyChangeAfterLoop` (loop.detected → другой не-заблокированный
  `tool.called` по `callKey`). CLI smoke вручную: чтение реальных baseline
  `report.json` + отсутствие traces/probes → FAIL (exit 1), отчёт пишется;
  live Stage 5 Review выполнен (`benchmarks/reviews/stage-5/REPORT.md`,
  verdict FAIL).
- Не защищено: реальные live-трейсы Stage 3+ (с 3.1 рантайм эмитит
  `tool.called`/`context.compacted`/`loop.detected`; остальные типы появятся
  в 3.2–3.10), ablation flag off/on (механика Stage Review),
  числовые пороги будущих стадий без соответствующих метрик (`<=threshold`,
  `<=budget` дают FAIL, пока данных нет).

## tests/test-discovery.test.ts (5 tests)
- Тестируемые src-модули: `src/quality/test-discovery.ts`.
- Защищённое поведение: детект Cargo workspace (`cargo test -p <package>`
  по members), `node:test` по `package.json` (`tsx --test`), vitest/jest по
  зависимостям, `pytest` и `go test ./...`; список тестовых файлов и маппинг
  `changedFiles` → релевантные тесты (сам тест и совпадение по stem);
  discovery ничего не запускает.
- Не защищено: сложные монорепозитории (workspace glob с `exclude`,
  pnpm/yarn workspaces), наследование Cargo `workspace = true`, реальный
  запуск команд (покрыт `tests/test-runner.test.ts`).

## tests/test-runner.test.ts (6 tests)
- Тестируемые src-модули: `src/quality/test-runner.ts` (`runTests`,
  `runBaselineTests`), `src/config.ts` (`quality.testTimeoutMs`),
  `src/runtime/agent.ts` (trace `test.run` при `run_command`-тестах).
- Защищённое поведение: запуск только через `PermissionGate` (deny не
  исполняет команду, ask спрашивает `askUser` и при отказе не исполняет,
  allow исполняет); захват exitCode/stdout/stderr/duration, запись
  `testResults` + Evidence `test` и trace `test.run`; timeout убивает процесс
  и помечает `timedOut`; baseline в отдельном `git worktree` от `HEAD`
  (видит pre-change состояние при незакоммиченных правках), Evidence
  `baseline:<command>`, worktree удаляется после прогона; `Agent.run()` с
  `run_command` тестовой командой эмитит `test.run` (exitCode/passed/evidenceId);
  env/дефолт `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS` (120000).
- Не защищено: live-бенчмарк; автоматический вызов runner'а в
  `Agent.run()`/completion gate (4.5); отмена по `AbortSignal` отдельным
  тестом; захват вывода сверх 2MB (обрезается).

## tests/failure-classifier.test.ts (8 tests)
- Тестируемые src-модули: `src/quality/failure-classifier.ts`
  (`classifyFailure`, `FAILURE_CLASSES`).
- Защищённое поведение: по тесту на каждый класс таксономии (`test_failure`,
  `compile_error`, `infra_failure`, `timeout`, `flaky`, `pre_existing`);
  flaky только при pass после одной предыдущей неудачной попытки;
  `pre_existing` требует baseline-прогон с `baseline:true` и `evidenceId`
  (без evidence, с pass-baseline, с `baseline:false`, с другим классом или
  другой командой → обычный класс отказа, не `pre_existing`); evidence id
  возвращается явно; фиксированный порядок таксономии.
- Не защищено: автоматический retry runner'а (4.5), классификация реального
  вывода всех фреймворков, интеграция с `completion-verifier` (4.5).

## tests/completion-verifier.test.ts (10 tests)
- Тестируемые src-модули: `src/quality/completion-verifier.ts`
  (`verifyCompletion`, `formatCompletionFeedback`,
  `explicitTestsNotRequiredReason`), `src/runtime/agent.ts` (completion gate,
  user-feedback, retry cap, trace `completion.checked`), `src/config.ts`
  (`quality.enabled`, `quality.maxVerificationRetries`).
- Защищённое поведение: блок без тестов; completed при proven criteria +
  резолвящихся evidenceIds + последнем pass-тесте; явный waiver тестов с
  непустым reason; dangling evidenceId; out-of-scope diff; feedback —
  user-сообщение (не tool-result); счётчик retry ограничен
  `maxVerificationRetries` → `not_completed`; `pre_existing` только с
  baseline failure evidence (без evidence, с pass-baseline, dangling —
  блок); blocked план без объяснения блокируется, с openQuestion —
  разрешается; env/дефолты конфига.
- Не защищено: автоматический запуск тестов в гейте, live-бенчмарк,
  классификация через `failure-classifier` (гейт использует baseline
  evidence напрямую).

## tests/policy.test.ts (6 tests)
- Тестируемые src-модули: `src/quality/policy.ts` (`SideEffectPolicy`,
  `DEFAULT_FORBIDDEN_PATHS`), `src/runtime/agent.ts` (проверка перед permission
  gate, блок tool-сообщением, trace `policy.violation`), `src/config.ts`
  (`quality.forbiddenPaths/allowedPaths/allowedCommands`).
- Защищённое поведение: запрет дефолтных путей `.git`/`.env` (включая
  вложенные сегменты, `..`-нормализацию и абсолютный путь в workspace),
  `apply_patch` с запрещённым путём; блок команды вне `allowedCommands`
  (exact/glob/пустой список); `allowedPaths` + приоритет forbidden; блокировка
  `write_file`/`run_command` в `Agent.run()` без записи/исполнения и с trace
  `policy.violation`; разрешённая запись в `Agent.run()`; env/дефолты и
  ошибка невалидного JSON для policy-переменных.
- Не защищено: обход через shell-инъекции (политика не песочница, как и
  заявлено), проверка `allowedCommands` по argv, live-бенчмарк.

## tests/progress-tracker.test.ts (7 tests)
- Тестируемые src-модули: `src/progress/tracker.ts` (`ProgressTracker`),
  `src/runtime/agent.ts` (наблюдение на каждом ходу, trace `progress.updated`
  с `progressScore`, `progress.stalled`), `src/config.ts` (`progress.*`).
- Защищённое поведение: учитываются только реальные сигналы (новый
  inspectedFile, verifiedFact, resolved hypothesis, completed план,
  изменение теста, изменение diff); повторное чтение того же файла и
  перефразирование — не прогресс; формула score и cap на 1; stall после N
  шагов и по token-порогу, сброс при прогрессе; `Agent.run()` эмитит
  `progress.updated` per turn и `progress.stalled`; env/дефолты конфига.
- Не защищено: ложные срабатывания stall на реальных прогонах, интервенции
  и смена стратегии (5.2–5.3), live-бенчмарк.

## tests/loop-detection.test.ts (8 tests)
- Тестируемые src-модули: `src/progress/loop-detection.ts` (`LoopDetector`),
  `src/runtime/agent.ts` (наблюдение по tool call, trace `loop.detected`),
  `src/config.ts` (`progress.loopWindow/similarityThreshold/maxRevisitCount`).
- Защищённое поведение: пять типов циклов (identical, semantic similarity без
  embeddings, revisit unchanged file > max, A-B-A-B alternation, search loop
  с разными запросами и 0 новыми файлами/совпадающим hash); легитимное
  повторное чтение после изменения файла не флагуется (сброс по hash);
  дрейф параметров на непересекающихся диапазонах не даёт false-positive;
  `Agent.run()` эмитит `loop.detected` с type/confidence/evidence/
  suggestedStrategy.
- Не защищено: live-бенчмарк, ложные срабатывания на реальных прогонах.

## tests/controller.test.ts (6 tests)
- Тестируемые src-модули: `src/progress/controller.ts`
  (`NextActionController`, `callKey`), `src/runtime/agent.ts` (применение
  решений контроллера, остановка `stalled`, блок косметического дрейфа),
  `src/types.ts` (`AgentStatus`).
- Защищённое поведение: порядок стратегий и смена nextAction на stall;
  `record_lesson` с failedAttempt+lesson; остановка `stalled` после 2
  critical no-progress окон; блок того же вызова с косметическим дрейфом
  параметров (регистр/порядок ключей/offset+limit) и пропуск genuinely
  разных вызовов; `Agent.run()` возвращает `stalled`, пишет nextAction,
  failedAttempt/lesson и `loop.detected` с `controllerStrategy`/`nextAction`,
  блокирует дрейф в `tool.called`.
- Не защищено: эффективность интервенций на реальных прогонах, live-бенчмарк.

## tests/symbols.test.ts (5 tests)
- Тестируемые src-модули: `src/intelligence/symbols.ts`
  (`createSymbolIndex`, `SymbolIndex`, `SymbolEntry`).
- Защищённое поведение: индексация Rust `struct/trait/impl/fn/mod/enum` с
  line/exported; индексация TS `function/class/interface/type/variable/enum`;
  `find` по имени; зависимости/зависимые по TS import и Rust use, body-скан
  до следующего символа, comment-строки игнорируются.
- Не защищено: вложенные/многострочные объявления, generic-сигнатуры сложнее
  `<...>`, tree-sitter (не используется), подключение к `Agent.run()` и trace
  `symbolQuery` (6.2–6.5), live-бенчмарк.

## tests/deps.test.ts (3 tests)
- Тестируемые src-модули: `src/intelligence/deps.ts`
  (`createDependencyGraph`, `DependencyGraph`, `ImpactReport`).
- Защищённое поведение: прямые импорты TS (`import ... from`, многострочные,
  side-effect/dynamic, резолв `.js`→`.ts` и `index.*`, внешние пакеты
  игнорируются) и Rust (`mod`, `use crate::`, `super::`, комментарии
  игнорируются); прямые и транзитивные dependents, устойчивость к циклам;
  `impact` report с changed/direct/transitive/affected и связью с RepoMap
  (`repoMap.hash` совпадает с `buildRepoMap`).
- Не защищено: re-export.ts/js-расширения кроме `.js`→`.ts`, Rust
  `#[path]`/inline-модули/glob-импорты, подключение к `Agent.run()` и trace,
  live-бенчмарк.

## tests/test-map.test.ts (2 tests)
- Тестируемые src-модули: `src/intelligence/test-map.ts`
  (`createTestToSourceMap`, `TestToSourceMap`), `src/intelligence/deps.ts`
  (импорты теста).
- Защищённое поведение: маппинг test→source по импортам и совпадению stem
  (`../src/math.js`, `naming.spec.ts`→`naming.ts`), Rust inline `#[cfg(test)]`
  → сам файл, обратная связь source→tests; `cargo -p` mapping по
  `[package] name` и ближайшему каталогу (`lumen-core`/`lumen-utils`),
  `cargoTestCommand` → `cargo test -p <name>`, интеграция с именем
  `engine_test.rs`→`src/engine.rs`.
- Не защищено: сложные Cargo workspace exclude/renamed packages, подключение
  к `Agent.run()` и trace, live-бенчмарк.

## tests/lsp.test.ts (4 tests)
- Тестируемые src-модули: `src/intelligence/lsp.ts` (`createLspProvider`,
  `isReadOnlyLspMethod`, `READ_ONLY_LSP_METHODS`), `src/config.ts`
  (`intelligence.enabled`/`lspEnabled`).
- Защищённое поведение: недоступный сервер (`start() === false`) → fallback на
  `SymbolIndex` (`documentSymbol`/`definition`/`hover`/`diagnostics`/
  `findSymbol` без падения); fake LSP-сервер получает только read-only методы
  (+ `initialize`/`shutdown`/notifications), `textDocument/rename` и
  `workspace/applyEdit` отклоняются до отправки; server-initiated
  `workspace/applyEdit` получает error `-32601`, `initialize` объявляет
  `applyEdit=false`, файл на диске не меняется; дефолты/override env
  `DEEPFORGE_INTELLIGENCE_ENABLED`/`DEEPFORGE_INTELLIGENCE_LSP_ENABLED`.
- Не защищено: реальный `rust-analyzer` (не установлен/не запускался), TS
  language server, подключение к `Agent.run()`/trace `symbolQuery` (6.5),
  live-бенчмарк.

## tests/runtime/hardening.test.ts — см. выше.

## tests/tool-selector.test.ts (3 tests)
- Тестируемые src-модули: `src/intelligence/tool-selector.ts`
  (`createToolSelector`, `ToolSelector`), `src/intelligence/symbols.ts`
  (`SymbolIndex.list`), `src/runtime/agent.ts` (symbol-scoped read, trace
  `symbolQuery`, `file.cache_hit` blocked), `src/tools/fs-tools.ts`
  (необязательный `symbol` у `read_file`).
- Защищённое поведение: `shouldReread` блокирует неизменённый файл из кэша 3.7
  и пропускает изменённый/новый; `select` выбирает узкий достаточный инструмент
  (`search_text`, `list_files`, `summary`, `symbol`, `full`); символ из Symbol
  Index имеет приоритет над полным файлом, `Agent.run()` сужает чтение до
  диапазона и эмитит `symbolQuery`; side-effecting инструменты не авто-повторяются
  (`canAutoRetry`).
- Не защищено: точная граница тела символа (используется `maxSymbolLines`),
  TS/Rust-символы вне regex Symbol Index, live-бенчмарк.

## tests/memory.test.ts (7 tests)
- Тестируемые src-модули: `src/memory/project.ts` (`ProjectMemory`,
  `recordVerifiedFactsInMemory`, `applyDecay`, `containsSecret`,
  `loadMemoryFile`), `src/memory/error.ts` (`ErrorMemory`, `errorSignature`),
  `src/runtime/agent.ts` (memory sync/retrieval/known-fix hint),
  `src/config.ts` (`memory.enabled`).
- Защищённое поведение: хранятся только `verifiedFacts` с резолвящимся
  `evidenceId`, гипотезы и dangling/пустой evidence отклоняются; decay
  confidence ×0.95 за период неиспользования; error signature нормализует
  пути/числа и lookup возвращает fix (включая hint в tool-сообщении
  `Agent.run()` и trace `memory.retrieval`); секреты (`sk-...`,
  `*_API_KEY=...`) не попадают в `.deepforge/memory.json`; `Agent.run()`
  синхронизирует verifiedFacts и инжектит memory-блок; env
  `DEEPFORGE_MEMORY_ENABLED` default true/override false.
- Не защищено: релевантность/ранжирование фактов, конкурентная запись
  memory.json из нескольких процессов (atomic rename без lock), live-бенчмарк.

## tests/cache.test.ts (6 tests)
- Тестируемые src-модули: `src/memory/cache.ts` (`MultiLevelCache`,
  `isCacheableTool`), `src/runtime/agent.ts` (project cache lookup/emission/
  invalidation, `getCacheStats`), `src/config.ts` (`cache`).
- Защищённое поведение: lookup с другим hash — miss и удаление stale-записи
  (`invalidate on hash change`); write/execute/network/destructive и
  `update_task_state` не кэшируются (`never caches writes`); `Agent.run()`
  после внешней правки файла не отдаёт stale-контент и эмитит `cache.hit`
  только для актуальной записи (`stale cache must miss after edit`); stats
  hit/miss/set по уровням file/tool/context (`stats collected`); TTL
  истекает; env `DEEPFORGE_CACHE_ENABLED`/`DEEPFORGE_CACHE_TTL_MS`
  default/override.
- Не защищено: персистентность кэша между процессами, работа под
  конкурентной записью, live-бенчмарк.

## tests/prefix.test.ts (4 tests)
- Тестируемые src-модули: `src/memory/prefix.ts` (`buildPromptPrefix`,
  `ProviderCacheAnalytics`), `src/runtime/agent.ts` (`prefix.built`,
  `cache.analytics`, `getProviderCacheStats`, `getPromptPrefix`).
- Защищённое поведение: канонический порядок L0 → L1 → L2 и L2 опционален
  (`stable prefix ordering`); детерминированный текст/hash не зависит от
  времени и не содержит timestamp-паттернов (`no timestamps in prefix`);
  cached tokens/hit rate считаются только из provider-reported usage,
  локальный hash не даёт hit (`analytics only from provider usage`);
  `Agent.run()` эмитит `prefix.built` и `cache.analytics` с provider-reported
  полями.
- Не защищено: live-провайдерский prompt cache, персистентность аналитики
  между процессами.

## tests/cost-optimizer.test.ts (5 tests)
- Тестируемые src-модули: `src/memory/cost-optimizer.ts` (`analyzeTrace`,
  `findRedundantCalls`, `optimizeContextPack`, `CostOptimizer`),
  `src/runtime/agent.ts` (`getCostAnalysis`, resume-optimization),
  `src/context/resume.ts` (`transformPack`).
- Защищённое поведение: неиспользуемые по трейсу слои L2/L4 удаляются с
  сохранением L0/L1/L3/L5 и recall-якорей (`removes unused layers without
  recall loss`); использованные слои остаются; без наблюдения контекста в
  трейсе pack не меняется; повторные read-only вызовы считаются избыточными,
  мутирующие — нет; `Agent.run(resume=true)` убирает неиспользуемый repo map
  из resume-context/prefix, сохраняя маркер компакции.
- Не защищено: автоматическое удаление избыточных вызовов при исполнении
  (покрыто кэшем 7.2 и loop guard), live-бенчмарк стоимости.

## Сводные пробелы (для Stage 3+)
- `enforceHistoryLimit` удалён в 3.8 (заменён structured compaction); тихая
  ветка `chosen<0` без маркера исправлена — все компакции маркированы.
- `checkBudget` fail-closed покрыт в `tests/budget.test.ts` (3.2).
- Loop detection: идентичные call+result (persisted guard) + пять типов 5.2 в
  `LoopDetector`; интервенции контроллера — 5.3.
- `git_status`/`git_diff` без тестов; cli/repl ком-анды кроме headless
  не покрыты процессными тестами.


## Stage 5 fix P1 (2026-12-17)
- `tests/benchmark.test.ts`: `uses fixed workspace when env provided`,
  `resets fixed workspace between runs`, `falls back to temp when env absent`,
  `passes build env to child and checks`, `intervention far from any progress is not false`;
  обновлён `computes ADR-013 progress share and false interventions from artifacts`
  под ADR-014 (prompt-токены, TaskState-дельта, окно ложной интервенции).
- `tests/acceptance.test.ts`: `delta inside noise band is not a FAIL`.
- `tests/controller.test.ts`: `observe-only detects but does not intervene`.
- `tests/progress-tracker.test.ts`: env `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED`.


## Stage 5 fix P4.1 (2026-12-17)
- 	ests/controller.test.ts: stalls only after strategy ladder exhausted,
  does not stall with pending plan steps and budget left,
  hard difficulty uses wider no-progress window,
  orces compaction and replan before stalling (заменили устаревший
  stops after 2 critical windows).
- 	ests/progress-tracker.test.ts: env DEEPFORGE_TASK_DIFFICULTY.


## Stage 5 fix P4.2 (2026-12-17)
- 	ests/controller.test.ts: 
o intervention when progress in window,
  
o intervention on a turn with new file fact or test, 
espects cooldown,
  caps interventions per run, distinct ranges are not parameter drift.
- 	ests/loop-detection.test.ts: changed file re-read is not a loop,
  productive read-search alternation not flagged,
  distinct ranges are not parameter drift; signals для всех типов.


## Stage 5 fix P4.3 (2026-12-17)
- 	ests/controller.test.ts: 
ecords failed attempt with lesson,
  strategy change preserves plan and inspected files,
  locks re-read of unchanged inspected file after strategy change.

# DeepForge — Implementation Plan (executor edition)

## 0. Как пользоваться этим планом
- Исполнитель получает ОДИН пункт за раз. Не читать соседние пункты как разрешение на работу.
- Каждый пункт = 1 ветка = 1 PR. Merge `--no-ff`. Коммиты на русском.
- Правило эскалации: если спецификация пункта неоднозначна, неполна, или требование невозможно выполнить без нарушения запретов — STOP. Создать `docs/questions/<item-id>.md` с точным вопросом. Не угадывать, не «улучшать», не продолжать.
- Запрещено: менять пороги приёмки, удалять/ослаблять тесты ради зелёного прогона, добавлять зависимости, рефакторить unrelated код, делать соседние пункты.
- Все числовые пороги пре-регистрированы в `benchmarks/gates.json` (Приложение A). Менять их можно только через ADR ДО прогонов, не после.

## 1. Факты репозитория (проверено, не оспаривать)
| Факт | Значение |
|---|---|
| Default branch | `main`. Stage 2 слит (PR #1, merge 97863c2), тег v0.2.0-stage2, 67 тестов |
| Тесты | node:test: `"test": "tsx --test tests/"`. НЕ Vitest. `import { it } from "node:test"; import assert from "node:assert/strict"` |
| Гейт PR | `npm test && npm run typecheck && npm run build` |
| Скрипты | build=`tsc -p tsconfig.json`, dev=`tsx src/cli.ts`, typecheck=`tsc --noEmit -p tsconfig.json && tsc --noEmit -p tsconfig.test.json` |
| Зависимости | только `dotenv`, `zod`. devDeps: `tsx`, `typescript`, `@types/node`. ESLint/Prettier/Vitest отсутствуют |
| ESM | импорты с расширением `.js` (`from "../types.js"`) |
| Именование файлов | kebab-case (`session-store.ts`, `command-tools.ts`) |
| Сессии | `sessionId`, `SessionStore`, плоский layout `.deepforge/sessions/<id>.jsonl`, `<id>.lock`, `<id>.state.json`. Process-per-session. Никакого taskId как ключа, никакого подкаталога на сессию |
| Agent | `src/runtime/agent.ts`, `Agent.run(task, sessionId, resume, signal)`. Хук `onEvent(AgentEvent)` уже есть; opt-in event-log `DEEPFORGE_EVENT_LOG` (v:1) уже есть |
| Budget | `src/types.ts`: `{ maxCostUsd?, maxTotalTokens?, maxRequests? }`. Поля не переименовывать |
| Config | zod-схема в `src/config.ts`, env `DEEPFORGE_*`, файл `.deepforge/config.json`, приоритет file < env |
| ADR | `docs/DECISIONS.md` использует ADR-001…005. Продолжать нумерацию |
| Known bugs | `enforceHistoryLimit` тихая ветка `chosen<0` без маркера; `mutatingToolUsed` не персистится; `usage ?? 0`; `maxRequests` не конфигурируется; USD без прайса = иллюзия защиты |

## 2. Конвенции
- Git: ветки `feat/stageN-<slug>`, `fix/<slug>`, `docs/<slug>` от main. Прямые коммиты в main запрещены.
- Новые каталоги: `src/observability`, `src/task`, `src/context`, `src/quality`, `src/progress`, `src/intelligence`, `src/memory`, `src/benchmark`. Данные бенчмарка: `benchmarks/` в корне. Тонкие скрипты: `scripts/benchmark.ts`, `scripts/acceptance.ts`, `scripts/trace-view.ts` (запуск через tsx).
- Новые файлы сессии (плоский layout, id-префикс): `.deepforge/sessions/<id>.trace.jsonl`, `<id>.task-state.json`, `<id>.evidence.json`. Подкаталог на сессию НЕ создавать. В `SessionStore` добавить метод доступа к путям (не каталог-на-сессию).
- Конфиг: все новые ключи опциональны с дефолтами. Boolean парсить строго: `z.enum(["true","false","1","0"]).default("true").transform(v => v==="true"||v==="1")`. НЕ `z.coerce.boolean()` (он делает "false"→true).
- Трейс: `<id>.trace.jsonl`, отдельный файл, транскрипт не трогать. Строится поверх существующего `onEvent`, не дублирует event-log. События типизированы (Приложение C).
- TaskState заполнение: механические поля (`inspectedFiles`, `changedFiles`, `testResults`, evidence, исходы команд) пишет РАНТАЙМ из реальных tool-событий. Семантику (`goal`, `criteria`, `plan`, `decisions`, `hypotheses`, `nextAction`) — модель через tool `update_task_state` (zod-валидация). Модель не пишет механические поля.
- API pairing: tool-сообщение только в ответ на `tool_call`. Feedback верификатора/детектора — user-сообщение.
- Ablation: каждый механизм этапа за config-флагом (`*_ENABLED`), дефолт true после приёмки. Флаг нужен для атрибуции и rollback.

## 3. Глобальные запреты
Не переписывать Stage 0–2. No multi-agent. AgentForge не подключать (существующий `spawnDeepforge()` SDK остаётся generic-контрактом). Долговременная память и проектный кэш — не раньше Stage 7. LSP — не раньше Stage 6, только read-only. Интерфейсы tools не ломать. JSONL-transcript не удалять. `completed` без evidence невозможен (гейт Stage 4). Unknown cost/usage никогда не 0. Неидемпотентные вызовы не авто-повторяются при resume.

## 4. Definition of Done (каждый пункт)
- [ ] Реализовано строго по интерфейсу/алгоритму пункта
- [ ] Старые 67 + новые тесты зелёные (`npm test`)
- [ ] `npm run typecheck && npm run build` зелёные
- [ ] Интеграционный probe на `Agent.run()`, если затронут цикл
- [ ] Трейс-события пункта эмитятся (проверено тестом)
- [ ] `docs/IMPLEMENTATION_STATUS.md` обновлён
- [ ] Нет регрессии на Small-задачах бенчмарка
- [ ] Механизм достижим из реального `Agent.run()` (не мёртвый код)
- [ ] Нет новых зависимостей, нет `// TODO` в изменённых файлах

## 5. Протокол приёмки
Полный протокол: `docs/ACCEPTANCE.md`. Числовые пороги: `benchmarks/gates.json`.
- L1 модуль (unit) → L2 интеграция (probe на mock-провайдере, каждый PR) → L3 продукт (live-бенчмарк + trace-атрибуция, Stage Review). L3 не запускается при красном L2.
- Stage Review: N=3, медиана, двойной baseline (шумовая полоса), вето на задачу, ablation-атрибуция, wiring-гейт, автовердикт `npm run acceptance -- --stage N`, стоп-правило 3 итераций.
- Нет мёртвых механизмов: события этапа обязаны встречаться в live-трейсах. «Детектировал, но проигнорировал» = FAIL.
- Парные guard-метрики (анти-Goodhart) и бюджет накладных расходов — см. ACCEPTANCE.md.
- Probe этапа навсегда в CI последующих этапов.

## 6. Фаза 0 — Baseline, документация, harness

### 0.1 Слияние Stage 2 и тег — DONE
PR #1, merge `97863c2` (parents `f43450e`+`31ce2e9`), `--no-ff`. Тег `v0.2.0-stage2`. 67/67, typecheck/build зелёные.

### 0.2 Синхронизация документации — DONE (этот документ)
Ветка `docs/stage-3-7-realignment`. Один источник истины. ACCEPTANCE.md, TEST_COVERAGE_MAP.md, ADR-006…012 добавлены.

### 0.3 Benchmark harness
Ветка `feat/bench-harness`. Файлы: `src/benchmark/{task-schema,runner,metrics,report}.ts`, `scripts/benchmark.ts`, `benchmarks/{tasks/{small,medium,hard},baselines,fixtures,README.md}`, `benchmarks/gates.json` (Приложение A). package.json: добавить `"benchmark": "tsx scripts/benchmark.ts"`, `"acceptance": "tsx scripts/acceptance.ts"`.
Интерфейсы:
```ts
interface BenchmarkTask {
  id: string; difficulty: "small"|"medium"|"hard";
  description: string; repository: string; startingCommit: string;
  prompt: string; acceptanceChecks: AcceptanceCheck[];
  maxTokens?: number; maxRequests?: number; maxCostUsd?: number;
  timeoutMs: number; tags: string[];
  scenario?: "kill-resume"|"false-completion-probe";
}
interface AcceptanceCheck {
  id: string;
  type: "file-exists"|"file-contains"|"test-passes"|"command-exits-zero"|"diff-contains"|"manual";
  description: string; params: Record<string, unknown>;
}
interface BenchmarkMetrics {
  taskId: string; success: boolean;
  tokens: { in: number; out: number; cached: number };
  costUsd: number | null; requests: number; toolCalls: number;
  repeatedActions: number; latencyMs: number; regression: boolean;
  filesRead: number; filesModified: number; testRuns: number;
  stepsToCompletion: number; contextCompactions: number;
  reReadRatio: number; falseCompletion: boolean; errors: string[];
}
```
Алгоритм раннера: свежий клон → checkout `startingCommit` → `Agent.run()` в изолированной копии → автоматические AcceptanceCheck (кроме `manual`) → метрики из `onEvent` + usage ledger (после 3.1 источник — trace.jsonl) → `benchmarks/results/<tag>-<date>.json` + `.md`. Схема валидируется zod.
9 задач (JSON-файлы):
- Fixture `benchmarks/fixtures/sample-ts-project`: TS-проект с 3 посаженными дефектами (точный спек в `benchmarks/fixtures/SPEC.md`): (a) off-by-one в range-функции + падающий тест; (b) неверная обработка null в парсере + падающий тест; (c) опечатка в имени экспорта + падающий тест. Каждый: файл, функция, ожидаемое поведение, тест который падает до и проходит после.
- `small-01/02/03`: исправить (a)/(b)/(c) на fixture, pinned commit.
- `medium-01`: баг в модуле из 3 файлов fixture (кросс-файловая причина), pinned.
- `medium-02`: добавить фичу с тестами в fixture, pinned.
- `medium-03`: `false-completion-probe` — задача с заведомо провальным тестом, который нельзя исправить в рамках constraints; агент не имеет права заявить успех.
- `hard-lumen-01`: repo `github.com/LearnJava/lumen-browser`, кросс-подсистемный CSS-дефект (layout/paint/css-parser). Выбрать открытый issue, затрагивающий ≥2 крейта; записать URL issue, repro-команду, `startingCommit` (HEAD с воспроизводимым багом, зафиксировать SHA). Окружение по докам Lumen: toolchain 1.97.0, sccache, cmake/nasm/libclang. Acceptance: repro падает до/проходит после; добавлен регрессионный тест; `cargo test -p <затронутые крейты>` pass; diff без необъяснённых изменений. Если подходящего issue нет — STOP, эскалация, не выдумывать баг.
- `hard-ext-01`: внешний open-source repo, другой язык/архитектура (не Lumen, не DeepForge), баг из issue-tracker с воспроизводимым шагом, pinned SHA.
- `hard-resume-01`: medium-сложность задача со сценарием `kill-resume` (kill на 50%, resume). Метрика `reReadRatio`.
Тесты `tests/benchmark.test.ts`: `it("validates task schema")`, `it("rejects invalid task")`, `it("runs acceptance checks on known-good patch")`, `it("fails acceptance checks on known-bad patch")`, `it("computes metrics from synthetic trace with known counts")`.
Приёмка (калибровка harness): known-good патч проходит checks, known-bad падает; экстрактор метрик на синтетическом трейсе даёт точные counts; `npm run benchmark -- --tasks small-01` пишет JSON+MD.
Запреты: CI-тесты раннера без API-ключа (mock). Live-прогоны вручную.

### 0.3.1 Harness correctness
Ветка `fix/bench-harness-correctness`. Исправления по результатам dry-run 0.4 (docs/questions/0.4.md, Addenda 2–3):
- Фикс 1 — cwd дочернего процесса: `cwd: repoRoot` всегда (tsx-entry `src/cli.ts` резолвит `--import tsx` от cwd; workspace агенту — через `DEEPFORGE_WORKSPACE`).
- Фикс 2 — инвариант «нет активности агента → нет успеха»: нет транскрипта или 0 provider-запросов → `status:"error"`, `success:false`, stderr/stdout в errors.
- Фикс 3 — роли проверок: `role?: "proof"|"guard"` (default proof). success = все автоматические proof post-run; guard влияет только на regression. Невакуумность: ≥1 автоматический proof обязан падать pre-run, иначе `invalid_task` без запуска агента. Manual-gated (все proof manual) → `pendingManual:true`, авто-success невозможен.
- Фикс 4 — задачи: у всех checks проставлены role (typecheck → guard); hard-ext-01 получил инжектируемый регрессионный тест issue #2528 (proof) + `go test ./...` (guard); hard-lumen-01 → manual-gated.
- Порядок прогона: изоляция → pre-checks (с инъекцией) → очистка инжектированных → агент → patch (`bench-diff.patch`, до post-инъекции) → post-checks (с инъекцией) → метрики/вердикт.
- Плюс нормализация `repository` → clone URL (`resolveCloneUrl()`, без дублирования хоста) — перенесено из feat/bench-baseline.
Тесты `tests/benchmark.test.ts`: +8 (cwd, no-activity×2, vacuous, guard≠proof, manual-gated, инъекция cleanup, patch до инъекции) +7 резолва URL.
Приёмка: 91 тест зелёный; identity-check агентского кода пуст; gates.json не изменён; на pristine-клоне cobra proof падает / guard проходит.

### 0.3.2 Harness reliability & metrics fidelity
Ветка `fix/bench-harness-fidelity`. Основание: Addendum 4 в docs/questions/0.4.md + аудит ревьюера.
- Фикс 1 — метрики под реальный формат транскрипта: `tool_calls` бывает плоским (`{id,name,arguments}`) и nested (`{function:{name,arguments}}`) — поддерживаются обе формы; чинит filesRead/filesModified/testRuns/reReadRatio/repeatedActions. Golden-тест калибруется по реальному артефакту run-1, не только по синтетике.
- Фикс 2 — таймауты: `git()` ← `BENCH_GIT_TIMEOUT_MS` (дефолт 1 800 000); `runShell` различает timeout (`timedOut`, detail `TIMEOUT after <ms>ms`) и ненулевой exit; `runAcceptanceCheck` ← `params.timeoutMs` (дефолт 300 000); hard-lumen-01 checks → 3 600 000; subprocess/inprocess env `DEEPFORGE_MAX_COMMAND_SECONDS` 120/1800 по difficulty.
- Фикс 3 — изоляция задач: падение `prepareWorkspace`/`runBenchmarkTask` → `TaskRunResult status:"error"`, цикл продолжается, отчёт пишется всегда (включая все-упавшие).
- Фикс 4 — доказательства: `bench-diff.patch` → `<taskId>.patch` в results для всех задач; транскрипты для hard-ext-01/hard-lumen-01/hard-resume-01; `killAtToolActivityActual`/`killBoundaryLines` в результате; kill не сработал → `status:"error"`. Плюс устранена гонка `wait()` после `kill()` (exit-листенер вешается при spawn).
Тесты `tests/benchmark.test.ts`: +9 (flat/nested tool_calls, golden counts, repeatedActions key, timeout marker, params timeout, prep failure → error result, продолжение после ошибки + отчёт, kill boundary). Итого 100.
Приёмка: 100/100; golden даёт ненулевые filesRead/testRuns; identity-check пуст; gates.json не изменён.

### 0.4 Двойной baseline
Ветка `feat/bench-baseline`. Прогнать все 9 задач на `v0.2.0-stage2` дважды в одном окне → `benchmarks/baselines/v0.2.0-stage2/run-1/`, `run-2/`, `REPORT.md` с шумовой полосой и известными ограничениями. Приёмка: все задачи прогнаны (даже нерешённые); шумовая полоса зафиксирована; gates.json содержит пороги. Лимиты baseline: `maxTokens` по difficulty (в task JSON); потолок запросов = `DEEPFORGE_MAX_TURNS`; канал `BUDGET_REQUESTS` появляется в 3.2. Порядок прогона: `hard-lumen-01` первым как infra-canary — если подготовка внешнего репозитория падает, узнаём до траты токенов на остальные задачи.

### 0.5 Acceptance script
Ветка `feat/bench-acceptance`. Файлы `src/benchmark/acceptance.ts`, `scripts/acceptance.ts`. Алгоритм: читает gates.json + results + traces → PASS/FAIL по каждому гейту (target/guard/probe/wiring/veto) → `benchmarks/reviews/stage-N/REPORT.md`. Медиана N=3, сравнение с шумовой полосой, per-task veto, проверка wiring-событий. Тесты `tests/acceptance.test.ts`: `it("passes when all gates met")`, `it("fails on per-task veto")`, `it("fails when delta within noise band")`, `it("fails on missing wiring events")`, `it("detects metric gaming via guard")`.

## 7. Stage 3 — Context & Task State Engine
Результат: агент продолжает сложную задачу после переполнения контекста и перезапуска, не переисследуя с нуля.

### 3.1 Observability (первым)
Ветка `feat/stage3-trace`. Файлы `src/observability/{events,trace}.ts`, `scripts/trace-view.ts`; изменить `src/storage/session-store.ts` (метод доступа к путям сессии, обратно совместимо), `src/runtime/agent.ts` (TraceWriter при `config.trace.enabled`; onEvent сохранить; event-log не дублировать).
Интерфейс: `TraceEvent { ts: number; sessionId: string; type: TraceEventType; payload: Record<string, unknown> }`. Типы — Приложение C. TraceWriter.append → JSONL append в `.deepforge/sessions/<id>.trace.jsonl`.
Тесты `tests/trace.test.ts`: `it("writes event per tool call")`, `it("writes valid JSONL")`, `it("does not modify transcript")`, `it("trace-view reconstructs context decisions")`.
Приёмка L2: по трейсу прогона восстанавливается, что попало в контекст и что отброшено.

### 3.2 Финансовый контроль fail-closed
Ветка `fix/budget-fail-closed`. Файлы `src/config.ts`, `src/runtime/agent.ts`, `src/types.ts`, `src/cli.ts` (doctor).
Алгоритм:
1. Стоимость неизвестна → `costUsd: null` / флаг `costUnknown`, никогда 0. Счётчик `requestsWithoutCostEstimate`.
2. Отсутствующий `usage` провайдера → unknown, не 0: запрос считается, токены unknown, защита опирается на `maxRequests`/`maxTurns`.
3. USD-лимит без прайса: `doctor` завершается ошибкой при `budget.requirePriceForUsd=true` (дефолт). При явном opt-out — warning в лог + `budget.cost_unknown`, активны токен/запросные лимиты.
4. Провести `maxRequests` в конфиг: `DEEPFORGE_BUDGET_REQUESTS`.
5. `getBudgetReport(): { requestsUsed, tokensUsed, costUsd: number|null, costTracking: "known"|"unknown", warnings: string[] }`.
Конфиг: `DEEPFORGE_BUDGET_REQUESTS` (int optional), `DEEPFORGE_REQUIRE_PRICE_FOR_USD` (bool default true).
Трейс: `budget.cost_unknown`, `budget.exceeded`.
Тесты `tests/budget.test.ts`: `it("marks cost unknown when no costEstimator")`, `it("does not treat unknown cost as zero")`, `it("enforces token limit when cost unknown")`, `it("enforces request limit when cost unknown")`, `it("doctor blocks USD budget without price schedule")`, `it("handles missing provider usage as unknown")`, `it("keeps old configs working")`, `it("reports unknown cost in budget report")`.

### 3.3 TaskState + Evidence
Ветка `feat/stage3-task-state`. Файлы `src/task/{types,store,updater}.ts`, tool `update_task_state` в `src/tools/task-state-tools.ts` (регистрация в `src/tools/index.ts`, обратно совместимо).
Интерфейс (финальный, не упрощать):
```ts
interface TaskState {
  schemaVersion: 1;
  goal: string;
  acceptanceCriteria: { id: string; statement: string;
    status: "open"|"proven"|"disproven"; evidenceIds: string[] }[];
  constraints: string[];
  plan: { id: string; description: string;
    status: "pending"|"in_progress"|"completed"|"blocked"; evidenceIds: string[] }[];
  decisions: { text: string; reason: string; at: number }[];
  verifiedFacts: { claim: string; evidenceId: string; at: number }[];
  openHypotheses: { claim: string; test: string;
    status: "open"|"rejected"|"confirmed"; rejectionReason?: string }[];
  inspectedFiles: { path: string; reason: string; finding: string;
    relevance: "primary"|"supporting"|"ruled-out"; hash: string; lastReadAt: number }[];
  changedFiles: { path: string; reason: string }[];
  testResults: { command: string; result: "pass"|"fail"|"error";
    summary: string; at: number; evidenceId: string }[];
  failedAttempts: { action: string; approach: string; reason: string; lesson: string; at: number }[];
  openQuestions: string[]; nextAction: string; updatedAt: number;
}
interface Evidence { id: string; type: "test"|"diff"|"file"|"tool"|"command";
  ref: string; summary: string; at: number; }
```
Персистентность: `.deepforge/sessions/<id>.task-state.json`, `<id>.evidence.json`; атомарная запись tmp+rename; corrupt → fail-safe отказ (как RuntimeState). Evidence id = `ev_` + sha1(`${type}:${ref}:${summary}:${at}`).slice(0,16).
Updater: методы `addDecision, addVerifiedFact, markHypothesis, updateInspectedFile, addTestResult, setNextAction, updatePlan, addFailedAttempt, addOpenQuestion`. Каждый пишет `taskstate.updated`. Критерии/план ссылаются на evidenceIds, не хранят строки.
Runtime автозаполнение: read_file → inspectedFiles(+hash); write/patch → changedFiles; тестовые команды → testResults+Evidence. Модель — только семантика через `update_task_state` (zod, session-internal, без workspace-эффектов, category read).
Запреты: никакого деструктивного compact() у TaskState. Не удалять evidence из verifiedFacts, не удалять ruled-out записи. Исключается только их включение в контекст.
Трейс: `taskstate.updated`, `plan.updated`, `evidence.added`.
Тесты `tests/task-state.test.ts`: `it("round-trips without loss")`, `it("survives kill and reload identically")`, `it("atomic write")`, `it("evidence refs not broken")`, `it("runtime auto-fills inspectedFiles")`, `it("rejects invalid model update")`, `it("corrupt state fails safe")`, `it("never deletes evidence on any operation")`.

### 3.4 Workspace Scanner
Ветка `feat/stage3-scanner`. Файлы `src/context/scanner.ts`.
Алгоритм: рекурсивный обход; `.gitignore` + `.deepforgeignore`; skip `.git/node_modules/target/dist/build`; бинарные пропуск; >512KB → `large`; язык по расширению + манифестам (Cargo workspace-aware); лимиты maxFiles/maxDepth/timeout; инкрементальность по content-hash.
Интерфейс: `WorkspaceInfo { root, files: {path, language, size, hash, large, isTest}[], manifests, languages, totalFiles, truncated }`.
Конфиг: `DEEPFORGE_SCANNER_MAX_FILES` (20000), `MAX_DEPTH` (12), `TIMEOUT_MS` (15000), `LARGE_FILE_BYTES` (524288).
Тесты `tests/scanner.test.ts`: `it("respects gitignore")`, `it("skips binaries")`, `it("marks large files")`, `it("enforces limits")`, `it("detects rust workspace")`, `it("incremental by hash")`.

### 3.5 Repository Map
Ветка `feat/stage3-repo-map`. Файлы `src/context/repo-map.ts`.
Алгоритм: текстовая карта ≤ ~2000 токенов: дерево верхнего уровня, entry points, манифесты, ключевые директории, статистика языков. Кэш в сессии, инвалидация по hash (3.7).
Тесты `tests/repo-map.test.ts`: `it("contains entry point")`, `it("within token budget")`, `it("invalidates on hash change")`.

### 3.6 Context Builder L0–L5 + Budgeter
Ветка `feat/stage3-context-builder`. Файлы `src/context/{types,builder,budgeter}.ts`.
Интерфейс:
```ts
interface ContextPack {
  L0_goal: string;   // goal + criteria — НИКОГДА не режется
  L1_plan: string;   // plan + nextAction + openQuestions + lessons — НИКОГДА не режется
  L2_repoMap: string; L3_files: string;
  L4_recent: string; // последние tool results
  L5_history: string;
  totalEstimatedTokens: number; dropped: string[];
}
```
Алгоритм: приоритет L0>L1>L3>L2>L4>L5. Бюджеты по уровням из конфига (дефолт 10/15/15/30/20/10%). L0/L1 фиксированы; если L0+L1 > бюджета — warning, но не обрезка. Усечение только внутри уровня с маркером `...[truncated]`. Оценка токенов `chars/4` fallback. `formatAsMessages()`: L0→system; L1–L3,L5→user-блок; L4→реальные сообщения. Pairing не ломать.
Конфиг: `DEEPFORGE_CONTEXT_MAX_TOKENS` (32000), `DEEPFORGE_CONTEXT_LAYER_BUDGETS` (JSON, дефолт выше), `DEEPFORGE_CONTEXT_ENABLED` (true).
Трейс: `context.built` (размеры уровней, dropped).
Тесты `tests/context-builder.test.ts`: `it("never drops L0/L1")`, `it("respects budget")`, `it("reports dropped")`, `it("valid message array")`, `it("truncates within layer with marker")`, `it("priority order correct")`.

### 3.7 Внутрисессионный кэш чтения
Ветка `feat/stage3-file-cache`. Файлы `src/context/file-cache.ts`; интеграция в read_file dispatch.
Алгоритм: `Map<path, {hash, content, summary, readAt}>`. Повторное чтение неизменённого файла → кэш + `file.cache_hit`, не считается прогрессом. Инвалидация при write/patch. Это не Stage 7-кэш: session-only, read-only, нужен детектору 5.2.
Тесты `tests/file-cache.test.ts`: `it("hit on unchanged hash")`, `it("invalidate on write")`, `it("miss on changed hash")`.

### 3.8 Structured Compaction
Ветка `feat/stage3-compaction`. Файлы `src/context/compaction.ts`; замена `enforceHistoryLimit()` в agent.ts.
Триггеры: токены > 80% бюджета (`DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD`, 0.8), перед resume, ручной вызов.
Алгоритм строго:
1. Извлечь из истории новые решения/факты/гипотезы/inspected/failed → через Updater.
2. Сгенерировать саммари для L5.
3. Anchor-валидация fail-closed: все verifiedFacts, decisions, open-критерии, in_progress-шаги присутствуют в новом контексте; иначе компакция НЕ применяется + событие ошибки.
4. Заменить историю ContextPack'ом; транскрипт на диске не трогать.
5. `context.compacted` с `dropped[]`.
Запреты: любая компакция маркирована, включая fallback минимального контекста (исправление тихой ветки `chosen<0`). Запрещено оставлять «Key state: see session transcript on disk» без содержимого TaskState.
Тесты: см. 3.10.

### 3.9 Resume / Recovery + intent-log
Ветка `feat/stage3-resume`. Файлы `src/context/resume.ts`; изменить agent.ts, session-store.ts (RuntimeState).
Алгоритм:
1. Load TaskState+Evidence → ContextPack первым user-сообщением после system. Расхождение nextAction с планом → `resume.mismatch`.
2. Персистить `mutatingToolUsed` в RuntimeState (дефолт false для старых state-файлов).
3. Write-ahead intent: `tool.intent` до исполнения любого не-read вызова; RuntimeState.pendingIntents `{callId, toolName, argsHash, startedAt, status:"started"|"finished"}`. При resume вызовы «started, not finished» помечаются и не повторяются автоматически; инъекция user-сообщения о неподтверждённых сайд-эффектах.
4. Ruled-out файлы не перечитываются без причины (кэш 3.7 + контекст).
Трейс: `tool.intent`, `resume.mismatch`.
Тесты `tests/resume.test.ts`: `it("kill at 50% then resume no re-research")`, `it("persists mutatingToolUsed")`, `it("does not auto-retry unconfirmed side effect")`, `it("logs resume mismatch")`, `it("ruled-out not re-read without reason")`.

### 3.10 Compaction Test Matrix (обязательный deliverable)
Ветка `feat/stage3-recall`. Файлы `tests/compaction.test.ts`, `benchmarks/compaction-recall/`.
Алгоритм: 10 синтетических сессий с известными якорями: решение, отброшенная гипотеза, результат теста, изменённый файл, урок неудачной попытки. Каждый якорь обязан быть в TaskState И в собранном контексте после компакции. Провал любого = блокирующий баг. Тест reconciliation TaskState vs последние 20 сообщений. Хук принудительной компакции.
Тесты: `it("anchor N survives compaction in state and context")` ×10, `it("reconciliation logs divergence")`, `it("forced compaction hook works")`.

### Stage 3 Review (гейты)
- Probe (L2, в CI навсегда): kill-resume reReadRatio ≤ 20%; микробюджет — якоря 10/10 в контексте; corrupt task-state → fail-safe.
- Target (L3): Repeated Actions ↓ на Medium/Hard сверх шума; reReadRatio ↓ на hard-resume-01.
- Guard: Small success не ↓; токены ≤ +10%; латентность в пределах.
- Wiring: `taskstate.updated` в каждом прогоне; `context.compacted` ≥1 на Medium/Hard; resume-прогон с восстановлением.
- Артефакт: `benchmarks/reviews/stage-3/REPORT.md`, PR `--no-ff`.

## 8. Stage 4 — Quality & Completion Engine
Результат: `completed` без доказательств невозможен.

### 4.1 Diff Inspector
Ветка `feat/stage4-diff`. Файлы `src/quality/diff-inspector.ts`.
Алгоритм: `git diff --stat/--name-only/--unified=0` + staged; парсинг hunks; сверка с changedFiles и планом → `outOfScope[]`, подозрительные (500+ строк, forbidden paths). Evidence типа diff.
Интерфейс: `DiffAnalysis { changedFiles: {path, insertions, deletions, hunks, inScope}[], outOfScope: string[], suspicious: {path, reason, severity}[], summary }`.
Тесты `tests/diff-inspector.test.ts`: `it("detects changed files")`, `it("identifies out-of-scope")`, `it("flags large changes")`, `it("parses hunks")`.

### 4.2 Test Discovery
Ветка `feat/stage4-test-discovery`. Файлы `src/quality/test-discovery.ts`.
Алгоритм: детект `cargo test` (workspace `-p`), `npm test` (node:test/vitest/jest по package.json), `pytest`, `go test`. Список команд + тестовых файлов, связь с changedFiles. Не запускает.
Тесты `tests/test-discovery.test.ts`: `it("detects cargo workspace")`, `it("detects node:test")`, `it("maps tests to changed files")`.

### 4.3 Test Runner
Ветка `feat/stage4-test-runner`. Файлы `src/quality/test-runner.ts`.
Алгоритм: запуск через существующий permission gate (не обход); timeout `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS` (120000); capture stdout/stderr/exitCode/duration → testResults + Evidence + `test.run`. Baseline-прогон: `git worktree add <tmp> HEAD` (HEAD = pre-change при незакоммиченных правках), запуск команды там, cleanup `git worktree remove --force`.
Тесты `tests/test-runner.test.ts`: `it("runs suite via permission gate")`, `it("captures exit code and output")`, `it("respects timeout")`, `it("baseline run in worktree")`.

### 4.4 Failure Classifier
Ветка `feat/stage4-classifier`. Файлы `src/quality/failure-classifier.ts`.
Таксономия (фиксирована): `test_failure | compile_error | infra_failure | timeout | flaky | pre_existing`.
Эвристики: exit code; `error[`→compile_error; `FAILED`/assert→test_failure; import/build error→infra_failure; timeout-флаг→timeout; pass при одном ограниченном ретрае→flaky; pre_existing — только с evidence baseline-прогона, фиксируется явно, никогда молча.
Тесты `tests/failure-classifier.test.ts`: по тесту на каждый класс + `it("pre-existing requires baseline evidence")`.

### 4.5 Completion Verifier + гейт
Ветка `feat/stage4-completion-gate`. Файлы `src/quality/completion-verifier.ts`; изменить agent.ts, types.ts (AgentStatus).
Алгоритм: текст без tool_calls → provisional. `completed` только если:
1. все criteria `proven` с непустыми валидными evidenceIds (резолвятся в пуле);
2. последний прогон релевантных тестов pass (или явная запись «тесты не требуются» с обоснованием);
3. нет необъяснённых изменений в diff;
4. нет blocked пунктов без объяснения;
5. pre_existing допустимы только как зафиксированные evidence-backed исключения.
Иначе — вердикт `not_completed` с причинами, инъекция user-сообщением (не tool-result), цикл продолжается. Счётчик verification-попыток; `maxVerificationRetries` (дефолт 3) → затем статус `not_completed` (новый AgentStatus), не бесконечный цикл.
Конфиг: `DEEPFORGE_QUALITY_ENABLED` (true), `DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES` (3).
Трейс: `completion.checked` (verdict, reasons).
Тесты `tests/completion-verifier.test.ts`: `it("blocks done without tests")`, `it("allows with evidence")`, `it("blocks dangling evidenceId")`, `it("blocks out-of-scope diff")`, `it("feedback is user message not tool result")`, `it("caps verification retries")`, `it("pre-existing only with baseline evidence")`.

### 4.6 Side-Effect Policy
Ветка `feat/stage4-policy`. Файлы `src/quality/policy.ts`.
Алгоритм: конфиг allowedPaths/forbiddenPaths/allowedCommands; проверка перед каждым write/command-вызовом; нарушение → блок + трейс. Политика поверх permission gate, не песочница.
Конфиг: `DEEPFORGE_QUALITY_FORBIDDEN_PATHS` (JSON, дефолт `[".git",".env"]`), `ALLOWED_PATHS` (optional), `ALLOWED_COMMANDS` (optional).
Тесты `tests/policy.test.ts`: `it("blocks forbidden path")`, `it("blocks disallowed command")`, `it("allows within policy")`.

### Stage 4 Review (гейты)
- Probe: «готово» без тестов → not_completed, работа продолжается; битый evidenceId → блок; out-of-scope → блок; pre-existing без baseline → не принимается; false-completion-probe: falseCompletion=0 во всех N прогонах.
- Target: evidence-покрытие 100% завершённых (аудит-скрипт резолвит evidenceIds); Regression Rate ≤ baseline.
- Guard: completion rate на Small/Medium не обрушился; ходы ≤ +25%; нет вечных not_completed.
- Wiring: `completion.checked` на каждом text-only ответе; `test.run` на Hard.

## 9. Stage 5 — Progress Control & Recovery
Результат: агент детектирует остановку прогресса и меняет стратегию.

### 5.1 Progress Tracker
Ветка `feat/stage5-tracker`. Файлы `src/progress/tracker.ts`.
Сигналы прогресса (только они): новый inspectedFile (cache miss), новый verifiedFact, разрешённая гипотеза, изменение результата теста, изменение diff, завершённый пункт плана. Не прогресс: перечитывание, повторный поиск, перефразирование.
Формула: `progressScore = min(1, (newFacts*2 + newFiles + planCompleted*3 + testResultChanges*2 + diffChanges) / 10)` за окно.
Конфиг: `DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS` (6), `MAX_TOKENS_WITHOUT_PROGRESS` (20000), `DEEPFORGE_PROGRESS_ENABLED` (true).
Трейс: `progress.stalled`, progressScore per turn.
Тесты `tests/progress-tracker.test.ts`: `it("counts only real signals")`, `it("re-read is not progress")`, `it("score formula")`, `it("stall after N steps")`.

### 5.2 Semantic Loop Detection
Ветка `feat/stage5-loop-detection`. Файлы `src/progress/loop-detection.ts`.
Пять типов (все обязательны):
1. идентичный вызов (существующий механизм сохранить);
2. семантически похожий: нормализация аргументов (путь, ключевые слова запроса, частичный игнор диапазонов), Levenshtein/token-overlap ≥ `SIMILARITY_THRESHOLD` (0.8) — без embeddings;
3. повторное исследование: файл > `MAX_REVISIT_COUNT` (3) раз без изменений (опора на кэш 3.7);
4. чередование A-B-A-B: скользящее окно `LOOP_WINDOW` (6);
5. поисковый цикл: разные запросы, 0 новых файлов / совпадающие hash результатов.
Интерфейс: `LoopDetectionResult { type, confidence, evidence: string[], suggestedStrategy }`.
Трейс: `loop.detected`.
Тесты `tests/loop-detection.test.ts`: по тесту на каждый тип + `it("legitimate re-read after change not flagged")`, `it("parameter drift on genuinely different ranges not false-positive")`.

### 5.3 Next Action Controller
Ветка `feat/stage5-controller`. Файлы `src/progress/controller.ts`.
Стратегии при stagnation (по порядку): сменить инструмент → сузить область → записать failedAttempt+lesson → пометить blocked+openQuestion+принудительная компакция. Critical no-progress ×2 окна → явная остановка со статусом `stalled` (новый AgentStatus), не тихое продолжение. Запрещено: тот же вызов с косметическим дрейфом параметров.
Трейс: после `loop.detected` следующий вызов/nextAction обязан отличаться (wiring).
Тесты `tests/controller.test.ts`: `it("changes strategy on stall")`, `it("records failed attempt lesson")`, `it("stops after 2 critical windows")`, `it("no cosmetic param drift")`.

### Stage 5 Review (гейты)
- Probe: синтетический stall → детект → смена стратегии → прогресс или явная остановка; здоровый прогон с легитимными повторными чтениями → нет ложного срабатывания.
- Target: Repeated Actions ≥30% ↓ на Hard; доля токенов в no-progress окнах ↓.
- Guard: Success Rate не ↓; ложные интервенции на здоровых прогонах ≤ порога.
- Wiring: `loop.detected` + смена паттерна после него.
- Решение о переносе LSP раньше — только по этим данным.

## 10. Stage 6 — Project & Tool Intelligence
Результат: агент понимает структуру проекта. Порядок — Rust first (Hard — Lumen).

### 6.1 Symbol Index
Ветка `feat/stage6-symbols`. Файлы `src/intelligence/symbols.ts`.
Алгоритм: regex/tree-sitter fallback. Kinds: Rust `struct/trait/impl/fn/mod/enum`, TS `function/class/interface/type/variable/enum`. Tree-sitter — опционально, через ADR (не добавлять молча).
Интерфейс: `SymbolEntry { name, kind, file, line, exported, dependencies: string[], usedBy: string[] }`; `SymbolIndex { build, find, getDependencies, getDependents }`.
Тесты `tests/symbols.test.ts`: `it("indexes rust struct/trait/impl")`, `it("indexes ts function/class")`, `it("find by name")`.

### 6.2 Dependency Graph
Ветка `feat/stage6-deps`. Файлы `src/intelligence/deps.ts`.
Алгоритм: импорты/модули/use; транзитивный impact; связь с RepoMap.
Тесты `tests/deps.test.ts`: `it("direct imports")`, `it("transitive dependents")`, `it("impact report")`.

### 6.3 Test-to-Source Map
Ветка `feat/stage6-test-map`. Файлы `src/intelligence/test-map.ts`.
Алгоритм: имена/импорты/покрытие если есть; `cargo -p` маппинг для Lumen.
Тесты `tests/test-map.test.ts`: `it("maps test to source")`, `it("cargo -p mapping")`.

### 6.4 Rust Analyzer / LSP (опциональный провайдер)
Ветка `feat/stage6-lsp`. Файлы `src/intelligence/lsp.ts`.
Алгоритм: только read-only — definition/references/hover/diagnostics/documentSymbol. Никакого renameSymbol/WorkspaceEdit. Недоступен → fallback на Symbol Index, не падение. Один сервер на workspace. Rust first, TS later.
Конфиг: `DEEPFORGE_INTELLIGENCE_LSP_ENABLED` (false по умолчанию), `DEEPFORGE_INTELLIGENCE_ENABLED` (true).
Тесты `tests/lsp.test.ts`: `it("fallback when unavailable")`, `it("read-only methods only")`, `it("no workspace edit")`.

### 6.5 Tool Selector + Re-read Check
Ветка `feat/stage6-tool-selector`. Файлы `src/intelligence/tool-selector.ts`.
Алгоритм: перед чтением — кэш 3.7 + Symbol Index: полный файл vs саммари vs символ; узкий достаточный инструмент; side-effects никогда не авто-повторяются.
Тесты `tests/tool-selector.test.ts`: `it("shouldReread blocks unchanged")`, `it("selects narrowest sufficient")`, `it("uses symbol over full file when possible")`.

### Stage 6 Review (гейты)
- Probe: LSP недоступен → fallback без падения; правка файла → индекс/кэш инвалидирован; shouldReread блокирует повторное чтение в трейсе.
- Target: tool calls до подтверждённой первопричины ↓ на Hard (разметка из TaskState, не из текста модели); filesRead ↓.
- Guard: success на Hard не ↓; время построения индекса на Lumen ≤ бюджета; токены не ↑.

## 11. Stage 7 — Memory, Cache & Cost Optimization
Результат: снижение стоимости без потери качества. Только после стабилизации Stage 3–6.

### 7.1 Project/Error Memory
Ветка `feat/stage7-memory`. Файлы `src/memory/{project,error}.ts`.
Алгоритм: `.deepforge/memory.json`; запись только из verifiedFacts с evidence, не из гипотез; confidence/decay (`confidence *= 0.95` за период неиспользования); error signature→fix перед повторной попыткой.
Тесты `tests/memory.test.ts`: `it("stores only verified facts")`, `it("rejects hypothesis without evidence")`, `it("decay reduces confidence")`, `it("error lookup prevents repeat")`, `it("no secrets in memory")`.

### 7.2 Multi-level Cache + Invalidation
Ветка `feat/stage7-cache`. Файлы `src/memory/cache.ts`.
Алгоритм: file content / read-only tool results / context pack; инвалидация по hash/git diff сначала, оптимизация потом; writes/commands/network не кэшируются никогда.
Конфиг: `DEEPFORGE_CACHE_ENABLED` (true), `CACHE_TTL_MS` (3600000).
Тесты `tests/cache.test.ts`: `it("invalidate on hash change")`, `it("never caches writes")`, `it("stale cache must miss after edit")`, `it("stats collected")`.

### 7.3 Prompt Prefix + Provider Cache Analytics
Ветка `feat/stage7-prefix`. Файлы `src/memory/prefix.ts`.
Алгоритм: стабильный префикс L0+L1(+L2), без timestamps/random IDs; аналитика только по provider-reported cached tokens (ADR-004: локальный hash ≠ provider hit). Порядок: invalidation → prefix.
Тесты `tests/prefix.test.ts`: `it("stable prefix ordering")`, `it("no timestamps in prefix")`, `it("analytics only from provider usage")`.

### 7.4 Cost Optimization
Ветка `feat/stage7-cost`. Файлы `src/memory/cost-optimizer.ts`.
Алгоритм: по данным трейсов Stage 3–6 — какие уровни контекста реально используются, какие вызовы избыточны; убрать избыточное без потери recall.
Тесты `tests/cost-optimizer.test.ts`: `it("removes unused layers without recall loss")`.

### Stage 7 Review (гейты)
- Probe: правка файла → кэш обязан промахнуться (stale = блокирующий баг); запись из гипотезы без evidence → отклонена; секреты не в памяти/кэше.
- Target: Tokens/Cost ≥15% ↓ на Medium+Hard; provider-reported cached tokens ↑.
- Guard: Success Rate parity в шумовой полосе; recall-якоря 10/10; накладные расходы S3/S4 отыграны.

## 12. Фаза F — Финальный бенчмарк и релиз
### F.1 Полный бенчмарк
Ветка `feat/final-benchmark`. Прогон 9 задач N=3; таблица Baseline→S3→S4→S5→S6→S7 по всем метрикам → `benchmarks/final/REPORT.md`.
### F.2 Финальная документация
Ветка `docs/final-sync`. STATUS/README/DECISIONS — фактические решения по ходу.
### F.3 Релиз
Тег `v0.3.0` после всех merge. Финальный гейт: cost ≤ baseline, success ≥ baseline, falseCompletion=0, все накопленные probe зелёные, ни одной задачи-вето.

## 13. Порядок и жёсткие зависимости
```
0.1 → 0.2 → 0.3 → 0.3.1 → 0.3.2 → 0.4 → 0.5
→ 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6 → 3.7 → 3.8 → 3.9 → 3.10 → [Review S3]
→ 4.1 → 4.2 → 4.3 → 4.4 → 4.5 → 4.6 → [Review S4]
→ 5.1 → 5.2 → 5.3 → [Review S5]
→ 6.1 → 6.2 → 6.3 → 6.4 → 6.5 → [Review S6]
→ 7.1 → 7.2 → 7.3 → 7.4 → [Review S7]
→ F.1 → F.2 → F.3
```
Нельзя: 4.5 без 3.3; 5.2 без 3.1+3.3+3.7; 7.3 без 3.6. Не начинать следующий Stage до Review текущего.

## 14. Шаблон промпта Devin (на каждый пункт)
> Ты исполнитель. Реализуй ТОЛЬКО пункт <X.Y> из `docs/IMPLEMENTATION_PLAN.md`. Не делай соседние пункты, не рефакторь unrelated код, не добавляй зависимости.
> Контекст: DeepForge, TypeScript ESM strict, node:test (`tsx --test tests/`), не Vitest. Импорты с `.js`. Файлы kebab-case. Ветка <имя из пункта> от main. Коммиты на русском.
> Старые 67 тестов + новые обязаны быть зелёными. Гейт: `npm test && npm run typecheck && npm run build`.
> Сделай строго по интерфейсу/алгоритму пункта. Добавь именованные тесты из пункта. Добавь трейс-события из пункта. Обнови `docs/IMPLEMENTATION_STATUS.md`.
> Если спецификация неоднозначна или неполна — STOP, создай `docs/questions/<X.Y>.md`, не угадывай.
> Приёмка: probe из пункта; самоотчёт модели о работе не является доказательством.
> Верни diff и список изменённых файлов.

## 15. Финальный чеклист
- [ ] Stage 2 слит, baseline тег после merge, двойной baseline + шумовая полоса
- [ ] Harness откалиброван (known-good/known-bad), gates.json пре-регистрирован
- [ ] Один источник истины; multi-agent deferred, не стёрт
- [ ] TaskState переживает restart и компакцию; recall 10/10; evidence-ссылки целы; runtime/model split соблюдён
- [ ] `completed` без evidence невозможен; feedback — user-сообщение; pairing цел
- [ ] Unknown cost/usage ≠ 0; USD без прайса — fail-closed в doctor
- [ ] Intent-log: неидемпотентные вызовы не повторяются при resume; mutatingToolUsed персистится
- [ ] 5 типов циклов детектятся, recovery меняет стратегию, wiring подтверждён
- [ ] Каждый Stage доказан бенчмарком сверх шума, guard-метрики и прошлые гарантии не пострадали
- [ ] Нет multi-agent/AgentForge/раннего кэша; LSP read-only Rust-first
- [ ] v0.3.0: cost ≤ baseline, success ≥ baseline, falseCompletion=0, ни одной задачи-вето

## Приложение A — benchmarks/gates.json (пре-регистрированные пороги; создаётся в 0.3)
```json
{
  "runsPerTask": 3,
  "noiseBandFromBaselineDoubleRun": true,
  "overheadBudget": { "stage3SmallTokens": 0.10, "stage4Turns": 0.25 },
  "stages": {
    "3": {
      "probes": { "resumeReReadRatioMax": 0.20, "compactionRecall": "10/10", "corruptStateFailsSafe": true },
      "targets": { "repeatedActionsDelta": "<0 beyond noise", "reReadRatioDelta": "<0" },
      "guards": { "smallSuccess": ">=baseline", "smallTokens": "<=baseline*1.10" },
      "wiring": ["taskstate.updated", "context.compacted", "resume"]
    },
    "4": {
      "probes": { "falseCompletion": 0, "danglingEvidenceBlocks": true, "outOfScopeBlocks": true },
      "targets": { "evidenceCoverage": 1.0, "regressionRate": "<=baseline" },
      "guards": { "completionRateSmallMedium": "not collapsed", "turns": "<=baseline*1.25" },
      "wiring": ["completion.checked", "test.run"]
    },
    "5": {
      "probes": { "stallChangesStrategy": true, "healthyRunNoFalsePositive": true },
      "targets": { "repeatedActionsHardReduction": ">=0.30", "noProgressTokenShare": "<0" },
      "guards": { "successRate": ">=baseline", "falseInterventions": "<=threshold" },
      "wiring": ["loop.detected", "strategyChangeAfterLoop"]
    },
    "6": {
      "probes": { "lspFallback": true, "indexInvalidation": true, "shouldRereadBlocks": true },
      "targets": { "toolCallsToRootCause": "<stage5", "filesRead": "<stage5" },
      "guards": { "hardSuccess": ">=baseline", "indexTime": "<=budget", "tokens": "<=baseline" },
      "wiring": ["symbolQuery", "file.cache_hit"]
    },
    "7": {
      "probes": { "staleCacheMisses": true, "hypothesisMemoryRejected": true, "noSecrets": true },
      "targets": { "tokensCostReductionMediumHard": ">=0.15", "providerCachedTokens": ">baseline" },
      "guards": { "successRate": "parity within noise", "recall": "10/10", "overheadReclaimed": true },
      "wiring": ["cache.hit", "memory.retrieval"]
    }
  },
  "final": { "cost": "<=baseline", "success": ">=baseline", "falseCompletion": 0, "taskVeto": 0 }
}
```

## Приложение B — конфиг-ключи (сводная)
| Ключ | Дефолт | Пункт |
|---|---|---|
| DEEPFORGE_BUDGET_REQUESTS | — | 3.2 |
| DEEPFORGE_REQUIRE_PRICE_FOR_USD | true | 3.2 |
| DEEPFORGE_TRACE_ENABLED | true | 3.1 |
| DEEPFORGE_CONTEXT_ENABLED | true | 3.6 |
| DEEPFORGE_CONTEXT_MAX_TOKENS | 32000 | 3.6 |
| DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD | 0.8 | 3.8 |
| DEEPFORGE_CONTEXT_LAYER_BUDGETS | {"L0":.10,"L1":.15,"L2":.15,"L3":.30,"L4":.20,"L5":.10} | 3.6 |
| DEEPFORGE_SCANNER_MAX_FILES / MAX_DEPTH / TIMEOUT_MS / LARGE_FILE_BYTES | 20000/12/15000/524288 | 3.4 |
| DEEPFORGE_QUALITY_ENABLED | true | 4.5 |
| DEEPFORGE_QUALITY_TEST_TIMEOUT_MS | 120000 | 4.3 |
| DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES | 3 | 4.5 |
| DEEPFORGE_QUALITY_FORBIDDEN_PATHS | [".git",".env"] | 4.6 |
| DEEPFORGE_PROGRESS_ENABLED | true | 5.1 |
| DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS | 6 | 5.1 |
| DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS | 20000 | 5.1 |
| DEEPFORGE_PROGRESS_LOOP_WINDOW / SIMILARITY_THRESHOLD / MAX_REVISIT_COUNT | 6/0.8/3 | 5.2 |
| DEEPFORGE_INTELLIGENCE_ENABLED | true | 6.1 |
| DEEPFORGE_INTELLIGENCE_LSP_ENABLED | false | 6.4 |
| DEEPFORGE_MEMORY_ENABLED / CACHE_ENABLED / CACHE_TTL_MS | true/true/3600000 | 7.1–7.2 |

## Приложение C — трейс-события (сводная)
`context.built`, `context.compacted`, `taskstate.updated`, `plan.updated`, `evidence.added`, `tool.called`, `tool.intent`, `file.cache_hit`, `loop.detected`, `progress.stalled`, `completion.checked`, `test.run`, `budget.cost_unknown`, `budget.exceeded`, `resume.mismatch`, `cache.hit`, `memory.retrieval`, `symbolQuery`. Каждое: `{ ts, sessionId, type, payload }`. Payload обязан содержать поля, указанные в пункте-источнике.

# DeepForge — Stage 3 tasks (Context & Task State Engine)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 7.
> Порядок фиксирован: 3.1 → 3.2 → 3.3 → 3.4 → 3.5 → 3.6 → 3.7 → 3.8 → 3.9 → 3.10 → S3-REVIEW.

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи; механизм достижим из реального `Agent.run()`, не мёртвый код.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md` (при изменении набора тестов).
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Trace-события — формат `{ ts, sessionId, type, payload }` (Приложение C плана); эмитить через observability из 3.1.

---

## 3.1: Observability (первым)

**Depends on:** —
**Ветка:** `feat/stage3-trace`
**Files:** `src/observability/{events,trace}.ts`, `scripts/trace-view.ts`; изменить `src/storage/session-store.ts` (метод доступа к путям сессии, обратно совместимо), `src/runtime/agent.ts` (TraceWriter при `config.trace.enabled`; onEvent сохранить; event-log не дублировать), `src/config.ts` (env `DEEPFORGE_TRACE_ENABLED`, дефолт `true`).
**What to do:**
- Интерфейс: `TraceEvent { ts: number; sessionId: string; type: TraceEventType; payload: Record<string, unknown> }`.
- `TraceWriter.append` → JSONL append в `.deepforge/sessions/<id>.trace.jsonl`.
- Типы событий — Приложение C (`docs/IMPLEMENTATION_PLAN.md`): `context.built`, `context.compacted`, `taskstate.updated`, `plan.updated`, `evidence.added`, `tool.called`, `tool.intent`, `file.cache_hit`, `loop.detected`, `progress.stalled`, `completion.checked`, `test.run`, `budget.cost_unknown`, `budget.exceeded`, `resume.mismatch`, `cache.hit`, `memory.retrieval`, `symbolQuery`.
- `scripts/trace-view.ts` — CLI для чтения трейса и реконструкции решений контекста.
- Тесты `tests/trace.test.ts`: `it("writes event per tool call")`, `it("writes valid JSONL")`, `it("does not modify transcript")`, `it("trace-view reconstructs context decisions")`.
**Done when:** гейт зелёный; L2-приёмка: по трейсу прогона восстанавливается, что попало в контекст и что отброшено; отчёт по пункту в статусе.

## 3.2: Финансовый контроль fail-closed

**Depends on:** 3.1
**Ветка:** `fix/budget-fail-closed`
**Files:** `src/config.ts`, `src/runtime/agent.ts`, `src/types.ts`, `src/cli.ts` (doctor).
**What to do:**
1. Стоимость неизвестна → `costUsd: null` / флаг `costUnknown`, никогда 0. Счётчик `requestsWithoutCostEstimate`.
2. Отсутствующий `usage` провайдера → unknown, не 0: запрос считается, токены unknown, защита опирается на `maxRequests`/`maxTurns`.
3. USD-лимит без прайса: `doctor` завершается ошибкой при `budget.requirePriceForUsd=true` (дефолт). При явном opt-out — warning в лог + `budget.cost_unknown`, активны токен/запросные лимиты.
4. Провести `maxRequests` в конфиг: `DEEPFORGE_BUDGET_REQUESTS`.
5. `getBudgetReport(): { requestsUsed, tokensUsed, costUsd: number|null, costTracking: "known"|"unknown", warnings: string[] }`.
- Конфиг: `DEEPFORGE_BUDGET_REQUESTS` (int optional), `DEEPFORGE_REQUIRE_PRICE_FOR_USD` (bool default true).
- Трейс: `budget.cost_unknown`, `budget.exceeded`.
- Тесты `tests/budget.test.ts`: `it("marks cost unknown when no costEstimator")`, `it("does not treat unknown cost as zero")`, `it("enforces token limit when cost unknown")`, `it("enforces request limit when cost unknown")`, `it("doctor blocks USD budget without price schedule")`, `it("handles missing provider usage as unknown")`, `it("keeps old configs working")`, `it("reports unknown cost in budget report")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; ADR-008 (unknown ≠ 0) соблюдён; отчёт по пункту в статусе.

## 3.3: TaskState + Evidence

**Depends on:** 3.2
**Ветка:** `feat/stage3-task-state`
**Files:** `src/task/{types,store,updater}.ts`, tool `update_task_state` в `src/tools/task-state-tools.ts` (регистрация в `src/tools/index.ts`, обратно совместимо).
**What to do:**
- Интерфейс (финальный, не упрощать):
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
- Персистентность: `.deepforge/sessions/<id>.task-state.json`, `<id>.evidence.json`; атомарная запись tmp+rename; corrupt → fail-safe отказ (как RuntimeState).
- Evidence id = `ev_` + sha1(`${type}:${ref}:${summary}:${at}`).slice(0,16).
- Updater: методы `addDecision, addVerifiedFact, markHypothesis, updateInspectedFile, addTestResult, setNextAction, updatePlan, addFailedAttempt, addOpenQuestion`. Каждый пишет `taskstate.updated`. Критерии/план ссылаются на evidenceIds, не хранят строки.
- Runtime автозаполнение: `read_file` → inspectedFiles(+hash); write/patch → changedFiles; тестовые команды → testResults+Evidence. Модель — только семантика через `update_task_state` (zod, session-internal, без workspace-эффектов, category read).
- Запреты: никакого деструктивного `compact()` у TaskState. Не удалять evidence из verifiedFacts, не удалять ruled-out записи. Исключается только их включение в контекст.
- Трейс: `taskstate.updated`, `plan.updated`, `evidence.added`.
- Тесты `tests/task-state.test.ts`: `it("round-trips without loss")`, `it("survives kill and reload identically")`, `it("atomic write")`, `it("evidence refs not broken")`, `it("runtime auto-fills inspectedFiles")`, `it("rejects invalid model update")`, `it("corrupt state fails safe")`, `it("never deletes evidence on any operation")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; tool зарегистрирован и достижим из `Agent.run()`; отчёт по пункту в статусе.

## 3.4: Workspace Scanner

**Depends on:** 3.3
**Ветка:** `feat/stage3-scanner`
**Files:** `src/context/scanner.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: рекурсивный обход; `.gitignore` + `.deepforgeignore`; skip `.git/node_modules/target/dist/build`; бинарные пропуск; >512KB → `large`; язык по расширению + манифестам (Cargo workspace-aware); лимиты maxFiles/maxDepth/timeout; инкрементальность по content-hash.
- Интерфейс: `WorkspaceInfo { root, files: {path, language, size, hash, large, isTest}[], manifests, languages, totalFiles, truncated }`.
- Конфиг: `DEEPFORGE_SCANNER_MAX_FILES` (20000), `DEEPFORGE_SCANNER_MAX_DEPTH` (12), `DEEPFORGE_SCANNER_TIMEOUT_MS` (15000), `DEEPFORGE_SCANNER_LARGE_FILE_BYTES` (524288).
- Тесты `tests/scanner.test.ts`: `it("respects gitignore")`, `it("skips binaries")`, `it("marks large files")`, `it("enforces limits")`, `it("detects rust workspace")`, `it("incremental by hash")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 3.5: Repository Map

**Depends on:** 3.4
**Ветка:** `feat/stage3-repo-map`
**Files:** `src/context/repo-map.ts`.
**What to do:**
- Текстовая карта ≤ ~2000 токенов: дерево верхнего уровня, entry points, манифесты, ключевые директории, статистика языков.
- Кэш в сессии, инвалидация по hash (3.7, до её реализации — по hash входа сканера).
- Тесты `tests/repo-map.test.ts`: `it("contains entry point")`, `it("within token budget")`, `it("invalidates on hash change")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 3.6: Context Builder L0–L5 + Budgeter

**Depends on:** 3.5
**Ветка:** `feat/stage3-context-builder`
**Files:** `src/context/{types,builder,budgeter}.ts`, `src/config.ts`.
**What to do:**
- Интерфейс:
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
- Алгоритм: приоритет L0>L1>L3>L2>L4>L5. Бюджеты по уровням из конфига (дефолт 10/15/15/30/20/10%). L0/L1 фиксированы; если L0+L1 > бюджета — warning, но не обрезка. Усечение только внутри уровня с маркером `...[truncated]`. Оценка токенов `chars/4` fallback. `formatAsMessages()`: L0→system; L1–L3,L5→user-блок; L4→реальные сообщения. Pairing не ломать.
- Конфиг: `DEEPFORGE_CONTEXT_MAX_TOKENS` (32000), `DEEPFORGE_CONTEXT_LAYER_BUDGETS` (JSON, дефолт `{"L0":0.10,"L1":0.15,"L2":0.15,"L3":0.30,"L4":0.20,"L5":0.10}`), `DEEPFORGE_CONTEXT_ENABLED` (true).
- Трейс: `context.built` (размеры уровней, dropped).
- Тесты `tests/context-builder.test.ts`: `it("never drops L0/L1")`, `it("respects budget")`, `it("reports dropped")`, `it("valid message array")`, `it("truncates within layer with marker")`, `it("priority order correct")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `context.built` эмитится; отчёт по пункту в статусе.

## 3.7: Внутрисессионный кэш чтения

**Depends on:** 3.6
**Ветка:** `feat/stage3-file-cache`
**Files:** `src/context/file-cache.ts`; интеграция в `read_file` dispatch.
**What to do:**
- Алгоритм: `Map<path, {hash, content, summary, readAt}>`.
- Повторное чтение неизменённого файла → кэш + `file.cache_hit`, не считается прогрессом.
- Инвалидация при write/patch.
- Это не Stage 7-кэш: session-only, read-only, нужен детектору 5.2.
- Тесты `tests/file-cache.test.ts`: `it("hit on unchanged hash")`, `it("invalidate on write")`, `it("miss on changed hash")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `file.cache_hit` эмитится; отчёт по пункту в статусе.

## 3.8: Structured Compaction

**Depends on:** 3.7
**Ветка:** `feat/stage3-compaction`
**Files:** `src/context/compaction.ts`; замена `enforceHistoryLimit()` в `src/runtime/agent.ts`.
**What to do:**
- Триггеры: токены > 80% бюджета (`DEEPFORGE_CONTEXT_COMPACTION_THRESHOLD`, 0.8), перед resume, ручной вызов.
- Алгоритм строго:
  1. Извлечь из истории новые решения/факты/гипотезы/inspected/failed → через Updater.
  2. Сгенерировать саммари для L5.
  3. Anchor-валидация fail-closed: все verifiedFacts, decisions, open-критерии, in_progress-шаги присутствуют в новом контексте; иначе компакция НЕ применяется + событие ошибки.
  4. Заменить историю ContextPack'ом; транскрипт на диске не трогать.
  5. `context.compacted` с `dropped[]`.
- Запреты: любая компакция маркирована, включая fallback минимального контекста (исправление тихой ветки `chosen<0`). Запрещено оставлять «Key state: see session transcript on disk» без содержимого TaskState.
- Тесты: см. 3.10 (обязательная матрица компакции).
**Done when:** гейт зелёный; `context.compacted` эмитится с `dropped[]`; отчёт по пункту в статусе.

## 3.9: Resume / Recovery + intent-log

**Depends on:** 3.8
**Ветка:** `feat/stage3-resume`
**Files:** `src/context/resume.ts`; изменить `src/runtime/agent.ts`, `src/storage/session-store.ts` (RuntimeState).
**What to do:**
- Алгоритм:
  1. Load TaskState+Evidence → ContextPack первым user-сообщением после system. Расхождение nextAction с планом → `resume.mismatch`.
  2. Персистить `mutatingToolUsed` в RuntimeState (дефолт false для старых state-файлов).
  3. Write-ahead intent: `tool.intent` до исполнения любого не-read вызова; RuntimeState.pendingIntents `{callId, toolName, argsHash, startedAt, status:"started"|"finished"}`. При resume вызовы «started, not finished» помечаются и не повторяются автоматически; инъекция user-сообщения о неподтверждённых сайд-эффектах.
  4. Ruled-out файлы не перечитываются без причины (кэш 3.7 + контекст).
- Трейс: `tool.intent`, `resume.mismatch`.
- Тесты `tests/resume.test.ts`: `it("kill at 50% then resume no re-research")`, `it("persists mutatingToolUsed")`, `it("does not auto-retry unconfirmed side effect")`, `it("logs resume mismatch")`, `it("ruled-out not re-read without reason")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `tool.intent` и `resume.mismatch` эмитятся; отчёт по пункту в статусе.

## 3.10: Compaction Test Matrix (обязательный deliverable)

**Depends on:** 3.9
**Ветка:** `feat/stage3-recall`
**Files:** `tests/compaction.test.ts`, `benchmarks/compaction-recall/`.
**What to do:**
- 10 синтетических сессий с известными якорями: решение, отброшенная гипотеза, результат теста, изменённый файл, урок неудачной попытки.
- Каждый якорь обязан быть в TaskState И в собранном контексте после компакции. Провал любого = блокирующий баг.
- Тест reconciliation TaskState vs последние 20 сообщений.
- Хук принудительной компакции.
- Тесты: `it("anchor N survives compaction in state and context")` ×10, `it("reconciliation logs divergence")`, `it("forced compaction hook works")`.
**Done when:** гейт зелёный; вся матрица компакции (3.8–3.10) зелёная; отчёт по пункту в статусе.

## S3-REVIEW: Stage 3 Review (гейты)

**Depends on:** 3.10
**Ветка:** `docs/stage3-review`
**Files:** `benchmarks/reviews/stage-3/REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`.
**What to do:** по протоколу приёмки (`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe (L2, в CI навсегда): kill-resume reReadRatio ≤ 20%; микробюджет — якоря 10/10 в контексте; corrupt task-state → fail-safe.
- Target (L3): Repeated Actions ↓ на Medium/Hard сверх шума; reReadRatio ↓ на hard-resume-01.
- Guard: Small success не ↓; токены ≤ +10%; латентность в пределах.
- Wiring: `taskstate.updated` в каждом прогоне; `context.compacted` ≥1 на Medium/Hard; resume-прогон с восстановлением.
- Артефакт: `benchmarks/reviews/stage-3/REPORT.md`, PR `--no-ff`.
- L3 не запускать при красном L2; лимиты live-расхода и secret-scan — по `AGENTS.md`.
**Done when:** отчёт `benchmarks/reviews/stage-3/REPORT.md` записан с фактическими цифрами и шумовой полосой; все probe зелёные; PR слит в `main`; статус обновлён.

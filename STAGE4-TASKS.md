# DeepForge — Stage 4 tasks (Quality & Completion Engine)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 8.
> Порядок фиксирован: 4.1 → 4.2 → 4.3 → 4.4 → 4.5 → 4.6 → S4-REVIEW.

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи; механизм достижим из реального `Agent.run()`, не мёртвый код.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Trace-события — формат `{ ts, sessionId, type, payload }` (Приложение C плана); эмитить через observability из 3.1.
- Гейт Stage 4: `completed` без evidence невозможен; feedback верификатора — user-сообщение, не tool-result.

---

## 4.1: Diff Inspector

**Depends on:** 3.10, 0.5
**Ветка:** `feat/stage4-diff`
**Files:** `src/quality/diff-inspector.ts`.
**What to do:**
- Алгоритм: `git diff --stat/--name-only/--unified=0` + staged; парсинг hunks; сверка с changedFiles и планом → `outOfScope[]`, подозрительные (500+ строк, forbidden paths). Evidence типа diff.
- Интерфейс: `DiffAnalysis { changedFiles: {path, insertions, deletions, hunks, inScope}[], outOfScope: string[], suspicious: {path, reason, severity}[], summary }`.
- Тесты `tests/diff-inspector.test.ts`: `it("detects changed files")`, `it("identifies out-of-scope")`, `it("flags large changes")`, `it("parses hunks")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 4.2: Test Discovery

**Depends on:** 4.1
**Ветка:** `feat/stage4-test-discovery`
**Files:** `src/quality/test-discovery.ts`.
**What to do:**
- Алгоритм: детект `cargo test` (workspace `-p`), `npm test` (node:test/vitest/jest по package.json), `pytest`, `go test`. Список команд + тестовых файлов, связь с changedFiles. Не запускает.
- Тесты `tests/test-discovery.test.ts`: `it("detects cargo workspace")`, `it("detects node:test")`, `it("maps tests to changed files")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 4.3: Test Runner

**Depends on:** 4.2
**Ветка:** `feat/stage4-test-runner`
**Files:** `src/quality/test-runner.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: запуск через существующий permission gate (не обход); timeout `DEEPFORGE_QUALITY_TEST_TIMEOUT_MS` (120000); capture stdout/stderr/exitCode/duration → testResults + Evidence + `test.run`.
- Baseline-прогон: `git worktree add <tmp> HEAD` (HEAD = pre-change при незакоммиченных правках), запуск команды там, cleanup `git worktree remove --force`.
- Тесты `tests/test-runner.test.ts`: `it("runs suite via permission gate")`, `it("captures exit code and output")`, `it("respects timeout")`, `it("baseline run in worktree")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `test.run` эмитится; отчёт по пункту в статусе.

## 4.4: Failure Classifier

**Depends on:** 4.3
**Ветка:** `feat/stage4-classifier`
**Files:** `src/quality/failure-classifier.ts`.
**What to do:**
- Таксономия (фиксирована): `test_failure | compile_error | infra_failure | timeout | flaky | pre_existing`.
- Эвристики: exit code; `error[`→`compile_error`; `FAILED`/assert→`test_failure`; import/build error→`infra_failure`; timeout-флаг→`timeout`; pass при одном ограниченном ретрае→`flaky`; `pre_existing` — только с evidence baseline-прогона, фиксируется явно, никогда молча.
- Тесты `tests/failure-classifier.test.ts`: по тесту на каждый класс + `it("pre-existing requires baseline evidence")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 4.5: Completion Verifier + гейт

**Depends on:** 4.4
**Ветка:** `feat/stage4-completion-gate`
**Files:** `src/quality/completion-verifier.ts`, `src/config.ts`; изменить `src/runtime/agent.ts`, `src/types.ts` (AgentStatus).
**What to do:**
- Алгоритм: текст без tool_calls → provisional. `completed` только если:
  1. все criteria `proven` с непустыми валидными evidenceIds (резолвятся в пуле);
  2. последний прогон релевантных тестов pass (или явная запись «тесты не требуются» с обоснованием);
  3. нет необъяснённых изменений в diff;
  4. нет blocked пунктов без объяснения;
  5. `pre_existing` допустимы только как зафиксированные evidence-backed исключения.
- Иначе — вердикт `not_completed` с причинами, инъекция user-сообщением (не tool-result), цикл продолжается. Счётчик verification-попыток; `maxVerificationRetries` (дефолт 3) → затем статус `not_completed` (новый AgentStatus), не бесконечный цикл.
- Конфиг: `DEEPFORGE_QUALITY_ENABLED` (true), `DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES` (3).
- Трейс: `completion.checked` (verdict, reasons).
- Тесты `tests/completion-verifier.test.ts`: `it("blocks done without tests")`, `it("allows with evidence")`, `it("blocks dangling evidenceId")`, `it("blocks out-of-scope diff")`, `it("feedback is user message not tool result")`, `it("caps verification retries")`, `it("pre-existing only with baseline evidence")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `completion.checked` эмитится; отчёт по пункту в статусе.

## 4.6: Side-Effect Policy

**Depends on:** 4.5
**Ветка:** `feat/stage4-policy`
**Files:** `src/quality/policy.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: конфиг `allowedPaths`/`forbiddenPaths`/`allowedCommands`; проверка перед каждым write/command-вызовом; нарушение → блок + трейс. Политика поверх permission gate, не песочница.
- Конфиг: `DEEPFORGE_QUALITY_FORBIDDEN_PATHS` (JSON, дефолт `[".git",".env"]`), `DEEPFORGE_QUALITY_ALLOWED_PATHS` (optional), `DEEPFORGE_QUALITY_ALLOWED_COMMANDS` (optional).
- Тесты `tests/policy.test.ts`: `it("blocks forbidden path")`, `it("blocks disallowed command")`, `it("allows within policy")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## S4-REVIEW: Stage 4 Review (гейты)

**Depends on:** 4.6
**Ветка:** `docs/stage4-review`
**Files:** `benchmarks/reviews/stage-4/REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`.
**What to do:** по протоколу приёмки (`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe: «готово» без тестов → `not_completed`, работа продолжается; битый evidenceId → блок; out-of-scope → блок; pre-existing без baseline → не принимается; false-completion-probe: `falseCompletion=0` во всех N прогонах.
- Target: evidence-покрытие 100% завершённых (аудит-скрипт резолвит evidenceIds); Regression Rate ≤ baseline.
- Guard: completion rate на Small/Medium не обрушился; ходы ≤ +25%; нет вечных `not_completed`.
- Wiring: `completion.checked` на каждом text-only ответе; `test.run` на Hard.
- Артефакт: `benchmarks/reviews/stage-4/REPORT.md`, PR `--no-ff`.
- L3 не запускать при красном L2; лимиты live-расхода и secret-scan — по `AGENTS.md`.
**Done when:** отчёт записан с фактическими цифрами и шумовой полосой; все probe зелёные; PR слит в `main`; статус обновлён.

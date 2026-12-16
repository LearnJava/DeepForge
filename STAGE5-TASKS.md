# DeepForge — Stage 5 tasks (Progress Control & Recovery)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 9.
> Порядок фиксирован: 5.1 → 5.2 → 5.3 → S5-REVIEW.

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи; механизм достижим из реального `Agent.run()`, не мёртвый код.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Trace-события — формат `{ ts, sessionId, type, payload }` (Приложение C плана); эмитить через observability из 3.1.

---

## 5.1: Progress Tracker

**Depends on:** 4.6
**Ветка:** `feat/stage5-tracker`
**Files:** `src/progress/tracker.ts`, `src/config.ts`.
**What to do:**
- Сигналы прогресса (только они): новый inspectedFile (cache miss), новый verifiedFact, разрешённая гипотеза, изменение результата теста, изменение diff, завершённый пункт плана. Не прогресс: перечитывание, повторный поиск, перефразирование.
- Формула: `progressScore = min(1, (newFacts*2 + newFiles + planCompleted*3 + testResultChanges*2 + diffChanges) / 10)` за окно.
- Конфиг: `DEEPFORGE_PROGRESS_MAX_STEPS_WITHOUT_PROGRESS` (6), `DEEPFORGE_PROGRESS_MAX_TOKENS_WITHOUT_PROGRESS` (20000), `DEEPFORGE_PROGRESS_ENABLED` (true).
- Трейс: `progress.stalled`, `progressScore` per turn.
- Тесты `tests/progress-tracker.test.ts`: `it("counts only real signals")`, `it("re-read is not progress")`, `it("score formula")`, `it("stall after N steps")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `progress.stalled` эмитится; отчёт по пункту в статусе.

## 5.2: Semantic Loop Detection

**Depends on:** 5.1, 3.1, 3.3, 3.7
**Ветка:** `feat/stage5-loop-detection`
**Files:** `src/progress/loop-detection.ts`.
**What to do:**
- Пять типов (все обязательны):
  1. идентичный вызов (существующий механизм сохранить);
  2. семантически похожий: нормализация аргументов (путь, ключевые слова запроса, частичный игнор диапазонов), Levenshtein/token-overlap ≥ `SIMILARITY_THRESHOLD` (0.8) — без embeddings;
  3. повторное исследование: файл > `MAX_REVISIT_COUNT` (3) раз без изменений (опора на кэш 3.7);
  4. чередование A-B-A-B: скользящее окно `LOOP_WINDOW` (6);
  5. поисковый цикл: разные запросы, 0 новых файлов / совпадающие hash результатов.
- Интерфейс: `LoopDetectionResult { type, confidence, evidence: string[], suggestedStrategy }`.
- Трейс: `loop.detected`.
- Тесты `tests/loop-detection.test.ts`: по тесту на каждый тип + `it("legitimate re-read after change not flagged")`, `it("parameter drift on genuinely different ranges not false-positive")`.
- Конфиг: `DEEPFORGE_PROGRESS_LOOP_WINDOW` (6), `SIMILARITY_THRESHOLD` (0.8), `MAX_REVISIT_COUNT` (3) — см. Приложение B плана.
**Done when:** гейт зелёный; все перечисленные тесты проходят; `loop.detected` эмитится; отчёт по пункту в статусе.

## 5.3: Next Action Controller

**Depends on:** 5.2
**Ветка:** `feat/stage5-controller`
**Files:** `src/progress/controller.ts`, `src/types.ts` (AgentStatus).
**What to do:**
- Стратегии при stagnation (по порядку): сменить инструмент → сузить область → записать failedAttempt+lesson → пометить blocked+openQuestion+принудительная компакция.
- Critical no-progress ×2 окна → явная остановка со статусом `stalled` (новый AgentStatus), не тихое продолжение.
- Запрещено: тот же вызов с косметическим дрейфом параметров.
- Трейс: после `loop.detected` следующий вызов/nextAction обязан отличаться (wiring).
- Тесты `tests/controller.test.ts`: `it("changes strategy on stall")`, `it("records failed attempt lesson")`, `it("stops after 2 critical windows")`, `it("no cosmetic param drift")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## S5-REVIEW: Stage 5 Review (гейты)

**Depends on:** 5.3
**Ветка:** `docs/stage5-review`
**Files:** `benchmarks/reviews/stage-5/REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`.
**What to do:** по протоколу приёмки (`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe: синтетический stall → детект → смена стратегии → прогресс или явная остановка; здоровый прогон с легитимными повторными чтениями → нет ложного срабатывания.
- Target: Repeated Actions ≥30% ↓ на Hard; доля токенов в no-progress окнах ↓.
- Guard: Success Rate не ↓; ложные интервенции на здоровых прогонах ≤ порога.
- Wiring: `loop.detected` + смена паттерна после него.
- Решение о переносе LSP раньше — только по этим данным.
- Артефакт: `benchmarks/reviews/stage-5/REPORT.md`, PR `--no-ff`. L3 не запускать при красном L2; лимиты и secret-scan — по `AGENTS.md`.
**Done when:** отчёт записан с фактическими цифрами и шумовой полосой; все probe зелёные; PR слит в `main`; статус обновлён.

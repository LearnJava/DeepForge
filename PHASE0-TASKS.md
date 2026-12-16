# DeepForge — Phase 0 tasks (остаток)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, фаза 0.

Общие правила для каждой задачи (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи. Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Live-прогоны — только вручную и с соблюдением бюджета; secret-scan перед коммитом артефактов.

---

## 0.4: Двойной baseline

**Depends on:** 0.3.2
**Ветка:** `feat/bench-baseline`
**What to do:**
- Прогнать все 9 задач на `v0.2.0-stage2` дважды в одном окне → `benchmarks/baselines/v0.2.0-stage2/run-1/`, `run-2/`, `REPORT.md` с шумовой полосой и известными ограничениями.
- Приёмка: все задачи прогнаны (даже нерешённые); шумовая полоса зафиксирована; `gates.json` содержит пороги.
- Лимиты baseline: `maxTokens` по difficulty (в task JSON); потолок запросов = `DEEPFORGE_MAX_TURNS`; канал `BUDGET_REQUESTS` появляется в 3.2.
- Порядок прогона: `hard-lumen-01` первым как infra-canary — если подготовка внешнего репозитория падает, узнаём до траты токенов на остальные задачи.
**Done when:** оба run-каталога и `REPORT.md` с фактическими цифрами и ограничениями записаны; секрет-скан чист; статус обновлён.
> Известный блокер: `run-2/*.bench-events.jsonl` не сохранены — см. `benchmarks/baselines/v0.2.0-stage2/REPORT.md` и `docs/questions/0.4.md` (Addendum 5). Если блокер не снят — STOP и зафиксировать причину, не выдумывать метрики.

## 0.5: Acceptance script

**Depends on:** 0.4
**Ветка:** `feat/bench-acceptance`
**Files:** `src/benchmark/acceptance.ts`, `scripts/acceptance.ts`, `tests/acceptance.test.ts`.
**What to do:**
- Алгоритм: читает `gates.json` + results + traces → PASS/FAIL по каждому гейту (target/guard/probe/wiring/veto) → `benchmarks/reviews/stage-N/REPORT.md`.
- Медиана N=3, сравнение с шумовой полосой, per-task veto, проверка wiring-событий.
- Тесты `tests/acceptance.test.ts`: `it("passes when all gates met")`, `it("fails on per-task veto")`, `it("fails when delta within noise band")`, `it("fails on missing wiring events")`, `it("detects metric gaming via guard")`.
- Пороги приёмки — только в `benchmarks/gates.json`, менять только через ADR и до прогонов.
**Done when:** гейт зелёный; все перечисленные тесты проходят; скрипт выдаёт PASS/FAIL и пишет REPORT; статус обновлён.

# DeepForge — Phase F tasks (финальный бенчмарк и релиз)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 12.
> Порядок фиксирован: F.1 → F.2 → F.3.

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Live-прогоны — только вручную, с соблюдением лимитов и бюджета; raw-артефакты неприкосновенны; secret-scan перед коммитом артефактов.

---

## F.1: Полный бенчмарк

**Depends on:** S3-REVIEW, S4-REVIEW, S5-REVIEW, S6-REVIEW, S7-REVIEW
**Ветка:** `feat/final-benchmark`
**What to do:**
- Прогон 9 задач N=3; таблица Baseline→S3→S4→S5→S6→S7 по всем метрикам → `benchmarks/final/REPORT.md`.
- Фактические цифры, шумовая полоса `|run1−run2|`, инциденты/перезапуски, ограничения, blocked-список — не приукрашивать.
- Сырые артефакты (`*.transcript.jsonl`, `*.bench-events.jsonl`, `*.patch`) сохранить.
**Done when:** `benchmarks/final/REPORT.md` записан; прогоны выполнены в рамках лимитов; секрет-скан чист; статус обновлён.

## F.2: Финальная документация

**Depends on:** F.1
**Ветка:** `docs/final-sync`
**What to do:**
- Синхронизировать `docs/IMPLEMENTATION_STATUS.md`, `README.md`, `docs/DECISIONS.md` — фактические решения по ходу плана.
- Убрать расхождения план/статус/README; отразить итоговые метрики и ограничения.
**Done when:** документация соответствует фактическому состоянию; гейт зелёный; PR слит в `main`.

## F.3: Релиз

**Depends on:** F.2
**Ветка:** `docs/release-v0.3.0`
**What to do:**
- Тег `v0.3.0` после всех merge.
- Финальный гейт: cost ≤ baseline, success ≥ baseline, falseCompletion=0, все накопленные probe зелёные, ни одной задачи-вето.
**Done when:** тег `v0.3.0` создан и запушен; финальный гейт выполнен и зафиксирован в отчёте; статус обновлён.

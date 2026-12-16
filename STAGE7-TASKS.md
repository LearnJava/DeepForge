# DeepForge — Stage 7 tasks (Memory, Cache & Cost Optimization)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 11.
> Порядок фиксирован: 7.1 → 7.2 → 7.3 → 7.4 → S7-REVIEW. Только после стабилизации Stage 3–6.

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи; механизм достижим из реального `Agent.run()`, не мёртвый код.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Trace-события — формат `{ ts, sessionId, type, payload }` (Приложение C плана); эмитить через observability из 3.1.

---

## 7.1: Project/Error Memory

**Depends on:** 6.5
**Ветка:** `feat/stage7-memory`
**Files:** `src/memory/{project,error}.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: `.deepforge/memory.json`; запись только из verifiedFacts с evidence, не из гипотез; confidence/decay (`confidence *= 0.95` за период неиспользования); error signature→fix перед повторной попыткой.
- Конфиг: `DEEPFORGE_MEMORY_ENABLED` (true).
- Тесты `tests/memory.test.ts`: `it("stores only verified facts")`, `it("rejects hypothesis without evidence")`, `it("decay reduces confidence")`, `it("error lookup prevents repeat")`, `it("no secrets in memory")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 7.2: Multi-level Cache + Invalidation

**Depends on:** 7.1
**Ветка:** `feat/stage7-cache`
**Files:** `src/memory/cache.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: file content / read-only tool results / context pack; инвалидация по hash/git diff сначала, оптимизация потом; writes/commands/network не кэшируются никогда.
- Конфиг: `DEEPFORGE_CACHE_ENABLED` (true), `DEEPFORGE_CACHE_TTL_MS` (3600000).
- Тесты `tests/cache.test.ts`: `it("invalidate on hash change")`, `it("never caches writes")`, `it("stale cache must miss after edit")`, `it("stats collected")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 7.3: Prompt Prefix + Provider Cache Analytics

**Depends on:** 7.2, 3.6
**Ветка:** `feat/stage7-prefix`
**Files:** `src/memory/prefix.ts`.
**What to do:**
- Алгоритм: стабильный префикс L0+L1(+L2), без timestamps/random IDs; аналитика только по provider-reported cached tokens (ADR-004: локальный hash ≠ provider hit). Порядок: invalidation → prefix.
- Тесты `tests/prefix.test.ts`: `it("stable prefix ordering")`, `it("no timestamps in prefix")`, `it("analytics only from provider usage")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 7.4: Cost Optimization

**Depends on:** 7.3
**Ветка:** `feat/stage7-cost`
**Files:** `src/memory/cost-optimizer.ts`.
**What to do:**
- Алгоритм: по данным трейсов Stage 3–6 — какие уровни контекста реально используются, какие вызовы избыточны; убрать избыточное без потери recall.
- Тесты `tests/cost-optimizer.test.ts`: `it("removes unused layers without recall loss")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## S7-REVIEW: Stage 7 Review (гейты)

**Depends on:** 7.4
**Ветка:** `docs/stage7-review`
**Files:** `benchmarks/reviews/stage-7/REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`.
**What to do:** по протоколу приёмки (`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe: правка файла → кэш обязан промахнуться (stale = блокирующий баг); запись из гипотезы без evidence → отклонена; секреты не в памяти/кэше.
- Target: Tokens/Cost ≥15% ↓ на Medium+Hard; provider-reported cached tokens ↑.
- Guard: Success Rate parity в шумовой полосе; recall-якоря 10/10; накладные расходы S3/S4 отыграны.
- Артефакт: `benchmarks/reviews/stage-7/REPORT.md`, PR `--no-ff`. L3 не запускать при красном L2; лимиты и secret-scan — по `AGENTS.md`.
**Done when:** отчёт записан с фактическими цифрами и шумовой полосой; все probe зелёные; PR слит в `main`; статус обновлён.

# Вопрос / блокер — S5-REVIEW (Stage 5 Review)

**Статус: RESOLVED (вариант B) — выделен дополнительный бюджет ~10M+ токенов
и доработка раннера для trace; L3 выполняется. Но при подготовке L3
обнаружены блокеры в pre-registered гейтах/метриках (см. Addendum 1):
требуется решение до live-прогонов.**

## Что требует пункт

`STAGE5-TASKS.md:61` (S5-REVIEW) требует по протоколу приёмки
(`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe (L2): синтетический stall → детект → смена стратегии → прогресс или
  явная остановка; здоровый прогон с легитимными повторными чтениями → нет
  ложного срабатывания.
- Target (L3): Repeated Actions ≥30% ↓ на Hard; доля токенов в no-progress
  окнах ↓.
- Guard (L3): Success Rate не ↓; ложные интервенции на здоровых прогонах
  ≤ порога.
- Wiring (L3): `loop.detected` + смена паттерна после него.
- Артефакт `benchmarks/reviews/stage-5/REPORT.md` с фактическими цифрами и
  шумовой полосой; все probe зелёные; PR в `main`.

## Проверенные факты

- По `docs/questions/S3-REVIEW.md`, `docs/questions/S4-REVIEW.md` и
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md`: израсходовано ≈9.7M
  токенов из пре-регистрированного предохранителя 10M; остаток ≈0.3M.
  Владелец дважды выбирал вариант A (без live-прогонов сверх 10M) для
  S3-REVIEW и S4-REVIEW.
- Стоимость одного полного candidate-прогона 9 задач по baseline-артефактам
  ≈3.1–3.5M токенов; N=3 candidate-прогона требуют ≈10M+ токенов —
  существенно больше остатка ≈0.3M.
- `AGENTS.md` требует: перед новым live-прогоном считать остаток и при
  остатке ниже порога плана — STOP/эскалация; пороги `gates.json` и task JSON
  не менять. Live-прогоны не мокать.
- Candidate-прогоны Stage 5 не запускались; candidate results, traces и
  `probes.json` отсутствуют. `npm run acceptance -- --stage 5` без них не
  может построить verdict.
- Runner сохраняет `bench-events.jsonl`, но не `*.trace.jsonl` (known issue
  #13), а для L3 wiring-гейта Stage 5 (`loop.detected`,
  `strategyChangeAfterLoop`) нужны trace-артефакты candidate-прогонов.
- L1/L2-покрытие на момент эскалации: `npm test` — 234/234 pass, включая
  `tests/progress-tracker.test.ts` (сигналы/score/stall),
  `tests/loop-detection.test.ts` (5 типов, `legitimate re-read after change
  not flagged`, `parameter drift ... not false-positive`, интеграция
  `Agent.run()` с `loop.detected`), `tests/controller.test.ts`
  (`changes strategy on stall`, `records failed attempt lesson`,
  `stops after 2 critical windows`, `no cosmetic param drift`, интеграция
  `Agent.run()` со статусом `stalled` и заменой вызова после
  `loop.detected`). Отдельные probe-артефакты
  (`benchmarks/reviews/stage-5/probes.json`) не оформлялись.

## Вопрос

Как поступить с S5-REVIEW при исчерпанном бюджете baseline (остаток ≈0.3M
из 10M)?

## Варианты

- **A. Зафиксировать S5-REVIEW как BLOCKED (без live L3)** — не расходовать
  токены сверх предохранителя; оформить отчёт-заглушку
  `benchmarks/reviews/stage-5/REPORT.md`, статус и снять указатель, по
  аналогии с S3-REVIEW и S4-REVIEW. Stage 5 не считается принятым по L3.
- **B. Выделить дополнительный live-бюджет** на N=3 candidate-прогона
  (~10M+ токенов) и разрешить доработку раннера для сохранения trace-файлов;
  после этого выполнить L3 и записать `benchmarks/reviews/stage-5/REPORT.md`.
- **C. Ограниченный L3-прогон** (например, только small/medium или N<3) с
  явным отказом от полного Stage Review — не соответствует `ACCEPTANCE.md`
  (N=3, все задачи, медиана) и может использоваться только как
  информационный, не как приёмка этапа.

---

## Addendum 1 — блокеры pre-registered Stage 5 гейтов/метрик (до live-прогонов)

**Статус: RESOLVED — владелец выбрал вариант A.**

Resolution: `docs/DECISIONS.md` ADR-013 (до live-прогонов) фиксирует формулы
`noProgressTokenShare` / `falseInterventions`, производный wiring
`strategyChangeAfterLoop`, delta-форму `noProgressTokenShareDelta` и порог
`falseInterventions <= 2`; `benchmarks/gates.json` обновлён в рамках ADR-013.
Выделен дополнительный бюджет: N=2 свежих baseline-прогона с `--progress off`
(≈6–7M токенов) + N=3 candidate-прогона (≈10M токенов).

### Итог L3 (2026-12-17)

`npm run acceptance -- --stage 5` → verdict **FAIL** (отчёт
`benchmarks/reviews/stage-5/REPORT.md`): probes и wiring зелёные; targets
FAIL (`repeatedActionsHardReduction = -1.1905`, `noProgressTokenShareDelta =
+0.0093`), guards FAIL (`successRate 0.5556` vs `0.7778`,
`falseInterventions = 16` vs `<= 2`), veto FAIL (`hard-ext-01`,
`medium-02`). Фактический расход: baseline 6.08M (включая ≈2.06M на две
прерванные ENOSPC-попытки run-2), candidate 3.02M; всего ≈9.10M токенов.
Stage 5 не принят по L3; пороги post-hoc не менялись.

Даже при одобренном варианте B текущие `benchmarks/gates.json` и движок
`src/benchmark/acceptance.ts` не позволяют честно получить Stage 5 verdict:

1. **`falseInterventions: "<=threshold"` — порог не задан числом.** В
   `gates.json` стоит литерал `threshold`; `evaluateExpr()` не поддерживает
   такую форму и гарантированно вернёт FAIL `unsupported gate expression`.
   Числового порога нет ни в плане, ни в `ACCEPTANCE.md`. Менять
   `gates.json` можно только новым ADR **до** прогонов.
2. **`noProgressTokenShare: "<0"` — недостижимо для доли (≥0).** Движок
   оценивает plain-режим как абсолютное значение метрики кандидата; любая
   доля токенов не может быть `< 0`. По смыслу плана («доля токенов в
   no-progress окнах ↓») нужен delta/reduction относительно baseline, но и
   для этого нет данных baseline:
   - в baseline-артефактах нет `*.trace.jsonl` (trace появился в Stage 3.1
     после baseline), нет `progress.updated`;
   - у baseline run-2 отсутствует `*.bench-events.jsonl` (known issue #13),
     транскрипты сохранены только для hard-задач;
   - тем самым no-progress token share baseline по всем 9 задачам механически
     не восстановить из сохранённых артефактов.
3. **Метрики Stage 5 отсутствуют в `BenchmarkMetrics`/`metrics.ts`:**
   `noProgressTokenShare` и `falseInterventions` не вычисляются (движок
   получает `null` → FAIL). Нужно определить механическую формулу из
   trace/транскрипта (например, доля токенов ходов с `progressScore=0` и
   число интервенций контроллера на успешных/здоровых прогонах) — это новое
   решение, а не существующий код.
4. **`strategyChangeAfterLoop` в wiring — не trace-событие.** Ни
   `TraceEventType`, ни `agent.ts` такого события не эмитят;
   `evaluateWiring()` считает только события по `type`. Нужно либо
   производное вычисление из `loop.detected` + следующего `tool.called`
   (факт смены паттерна), либо явное событие — решение об интерпретации
   гейта.
5. **Дополнительный бюджет не покрывает свежий baseline.** Для корректного
   сравнения `noProgressTokenShare` (и шумовой полосы в том же окне) нужны
   либо новые ablation-прогоны baseline с выключенным механизмом (N=2
   прогона 9 задач ≈6–7M токенов сверх N=3 candidate ≈10M), либо явное
   решение использовать исторический baseline без этой метрики/заменить
   гейт.

Что уже можно сделать без изменения порогов (входит в «доработку раннера
для trace»): сохранять `*.trace.jsonl` (и `*.bench-events.jsonl`)для каждого
прогона в `scripts/benchmark.ts`/`runner.ts`, добавить тесты.

### Варианты

- **A (рекомендую).** Перед live-прогонами принять ADR-013, который
  (а) задаёт механические формулы `noProgressTokenShare` и
  `falseInterventions` из trace/транскрипта, (б) определяет
  `strategyChangeAfterLoop` как производную проверку по trace,
  (в) фиксирует числовой порог `falseInterventions` и корректную форму
  `noProgressTokenShare` (delta `<0`), и **выделяет ещё ≈6–7M токенов на
  N=2 свежих baseline-прогона с выключенным Stage 5** (плюс ≈10M на N=3
  candidate) — шумовая полоса и метрики считаются в одном окне. Затем
  выполнить L3.
- **B.** Использовать исторический baseline как есть: принять ADR-013 с
  пересмотром Stage 5 гейтов на метрики, вычислимые из доступных
  артефактов (например, `repeatedActionsHardReduction >= 0.30`,
  `successRate >= baseline`, `falseInterventions <= 0` по candidate-трейсам,
  wiring `loop.detected` + производный `strategyChangeAfterLoop`), а
  `noProgressTokenShare` оценивать только по candidate без сравнения с
  baseline либо заменить на token-share guard; бюджет ≈10M только на
  candidate.
- **C.** Зафиксировать S5-REVIEW как BLOCKED по аналогии с S3/S4 (без
  live-прогонов), зафиксировав несоответствия гейтов в отчёте и статусе.

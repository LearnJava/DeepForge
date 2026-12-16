# Вопрос / блокер — S5-REVIEW (Stage 5 Review)

**Статус: OPEN — ожидается решение владельца.**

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

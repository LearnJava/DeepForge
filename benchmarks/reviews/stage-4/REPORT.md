# Stage 4 Review — BLOCKED

**Verdict: BLOCKED (L3 live Stage Review не выполнялся).**

Причина: предохранитель суммарного live-расхода 10M токенов исчерпан
baseline-прогонами (≈9.7M, остаток ≈0.3M). Полный L3 Stage Review требует
N=3 candidate-прогона 9 задач (по baseline-артефактам один прогон ≈3.1–3.5M
токенов, итого ≈10M+), что запрещено без дополнительного решения владельца.
Владелец выбрал вариант A: зафиксировать S4-REVIEW как BLOCKED без
live-прогонов (см. `docs/questions/S4-REVIEW.md`).

## Что подтверждено фактически

- L1: `npm test` — 213/213 pass (см. `docs/IMPLEMENTATION_STATUS.md`),
  включая Stage 4 модули 4.1–4.6.
- L2-покрытие заявленных probe присутствует в CI-тестах:
  - «готово» без тестов → `not_completed` и работа продолжается —
    `tests/completion-verifier.test.ts` (`blocks done without tests`,
    `feedback is user message not tool result`, `caps verification retries`);
  - битый evidenceId → блок — `blocks dangling evidenceId`;
  - out-of-scope → блок — `blocks out-of-scope diff`;
  - pre-existing без baseline → не принимается — `pre-existing only with
    baseline evidence`;
  - wiring-события `completion.checked` / `test.run` эмитятся —
    `tests/completion-verifier.test.ts`, `tests/test-runner.test.ts`.
- Отдельные probe-артефакты (`benchmarks/reviews/stage-4/probes.json`) и
  `falseCompletion=0` как формальный live-probe не оформлялись — вынесено в
  отдельное решение/пункт.

## L3: почему нет цифр

- Candidate-прогоны Stage 4 не запускались; candidate results, traces и
  probes отсутствуют.
- `npm run acceptance -- --stage 4` не запускался: без candidate runs движок
  не может построить verdict.
- Метрики, медианы и шумовая полоса для candidate не выдумывались. Baseline
  шумовая полоса и цифры остаются в
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md`.

## Wiring / target / guard

Не оценивались (нет candidate-прогонов): `evidenceCoverage`,
`regressionRate`, `completionRateSmallMedium`, `turns`, wiring
`completion.checked` / `test.run`, per-task veto. Stage 4 не считается
принятым по L3.

## Что нужно для повторного открытия

1. Отдельное решение владельца о дополнительном live-бюджете (≈10M+ токенов
   на N=3).
2. Сбор trace-артефактов candidate-прогонов (раннер сохраняет
   `bench-events.jsonl`, но не `*.trace.jsonl`; known issue #13).
3. Оформление `probes.json` и формального L2-probe на `falseCompletion=0`.
4. Запуск `npm run acceptance -- --stage 4` после получения candidate runs и
   traces.

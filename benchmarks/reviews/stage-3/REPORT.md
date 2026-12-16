# Stage 3 Review — BLOCKED

**Verdict: BLOCKED (L3 live Stage Review не выполнялся).**

Причина: предохранитель суммарного live-расхода 10M токенов исчерпан
baseline-прогонами (≈9.7M, остаток ≈0.3M). Полный L3 Stage Review требует
N=3 candidate-прогона 9 задач (по baseline-артефактам один прогон ≈3.1–3.5M
токенов, итого ≈10M+), что запрещено без дополнительного решения владельца.
Владелец выбрал вариант A: зафиксировать S3-REVIEW как BLOCKED без
live-прогонов (см. `docs/questions/S3-REVIEW.md`).

## Что подтверждено фактически

- L1/L2 unit + integration тесты Stage 3: `npm test` — 174/174 pass
  (см. `docs/IMPLEMENTATION_STATUS.md`).
- L2-покрытие заявленных probe частично присутствует в CI-тестах:
  - якоря компакции 10/10 в TaskState и собранном контексте —
    `tests/compaction.test.ts` (`anchor 1…10 survives compaction in state
    and context`);
  - corrupt task-state → fail-safe — `tests/task-state.test.ts`;
  - kill-resume без повторного чтения — `tests/resume.test.ts`.
- Отдельные probe-артефакты (`benchmarks/reviews/stage-3/probes.json`) и
  пороговый reReadRatio ≤ 20% как формальный CI-probe не оформлялись —
  вынесено в отдельное решение/пункт.

## L3: почему нет цифр

- Candidate-прогоны Stage 3 не запускались; candidate results, traces и
  `probes.json` отсутствуют.
- `npm run acceptance -- --stage 3` не запускался: без candidate runs движок
  не может построить verdict.
- Метрики, медианы и шумовая полоса для candidate не выдумывались. Baseline
  шумовая полоса и цифры остаются в
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md`.

## Wiring / target / guard

Не оценивались (нет candidate-прогонов): `repeatedActionsDelta`,
`reReadRatioDelta`, `smallSuccess`, `smallTokens`, wiring
`taskstate.updated` / `context.compacted` / `resume`, per-task veto.
Stage 3 не считается принятым по L3.

## Что нужно для повторного открытия

1. Отдельное решение владельца о дополнительном live-бюджете (≈10M+ токенов
   на N=3).
2. Сбор trace-артефактов candidate-прогонов (раннер сейчас не сохраняет
   `*.trace.jsonl` / `*.bench-events.jsonl`, known issue #13).
3. Оформление `probes.json` и формального L2-probe на reReadRatio ≤ 20%.
4. Запуск `npm run acceptance -- --stage 3` после получения candidate runs и
   traces.

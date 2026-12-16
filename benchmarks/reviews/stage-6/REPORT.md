# Stage 6 Review — BLOCKED

**Verdict: BLOCKED (L3 live Stage Review не выполнялся).**

Причина: общий пре-регистрированный предохранитель live-расхода 10M токенов
исчерпан (≈9.7M на baseline `v0.2.0-stage2`), а отдельного бюджета на
S6-REVIEW владелец не выделял (S5-REVIEW шёл по отдельному решению ADR-013 и
израсходовал ≈9.10M). Кроме того, pre-registered гейты Stage 6 в
`benchmarks/gates.json`/`src/benchmark/acceptance.ts` невычислимы без нового
ADR: формы `<stage5` и `<=budget` не поддерживаются движком, метрики
`toolCallsToRootCause` и `indexTime` отсутствуют в экстракторе, baseline для
сравнения не определён. Владелец выбрал вариант A: зафиксировать S6-REVIEW
как BLOCKED без live-прогонов (см. `docs/questions/S6-REVIEW.md`).

## Что подтверждено фактически

- L1: `npm test` — 255/255 pass (см. `docs/IMPLEMENTATION_STATUS.md`),
  включая Stage 6 модули 6.1–6.5.
- L2-покрытие заявленных probe присутствует в CI-тестах:
  - LSP недоступен → fallback без падения — `tests/lsp.test.ts`
    (`fallback when unavailable`);
  - правка файла → индекс/кэш инвалидирован — `tests/tools`/кэш чтения и
    `tests/tool-selector.test.ts` (`shouldReread` пропускает изменённый hash);
  - `shouldReread` блокирует повторное чтение в трейсе — `tests/tool-selector.test.ts`
    (`shouldReread blocks unchanged`, интеграция `Agent.run()`/trace).
- Wiring-события Stage 6 (`symbolQuery`, `file.cache_hit`) реализованы и
  проверены интеграционным тестом `tests/tool-selector.test.ts`, но в живых
  candidate-трейсах не проверялись.
- Отдельный артефакт probe `benchmarks/reviews/stage-6/probes.json` не
  оформлялся — вынесено в отдельное решение/пункт.

## L3: почему нет цифр

- Candidate-прогоны Stage 6 не запускались; candidate results, traces и
  probes отсутствуют.
- `npm run acceptance -- --stage 6` не запускался: без candidate runs движок
  не может построить verdict, а текущие выражения гейтов и метрики требуют
  ADR до прогонов.
- Метрики, медианы и шумовая полоса для candidate не выдумывались. Baseline
  шумовая полоса и цифры остаются в
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md` и
  `benchmarks/baselines/stage5-progress-off/`.

## Wiring / target / guard

Не оценивались (нет candidate-прогонов): `toolCallsToRootCause`, `filesRead`,
`hardSuccess`, `indexTime`, `tokens`, wiring `symbolQuery`/`file.cache_hit`,
per-task veto. Stage 6 не считается принятым по L3.

## Что нужно для повторного открытия

1. Отдельное решение владельца о дополнительном live-бюджете (свежий baseline
   N=2 и candidate N=3 — ориентировочно ≈16–18M токенов).
2. ADR до live-прогонов: механическая формула `toolCallsToRootCause` из
   TaskState (не из текста модели), определение и числовой порог `indexTime`,
   форма сравнения `<stage5` и выбор baseline, правка `gates.json`.
3. Оформление `benchmarks/reviews/stage-6/probes.json` (L2, без токенов).
4. Запуск `npm run acceptance -- --stage 6` после получения candidate runs и
   traces.

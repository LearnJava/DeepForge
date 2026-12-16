# Stage 7 Review — BLOCKED

**Verdict: BLOCKED (L3 live Stage Review не выполнялся).**

Причина: общий пре-регистрированный предохранитель live-расхода 10M токенов
исчерпан (≈9.7M на baseline `v0.2.0-stage2`), а отдельного бюджета на
S7-REVIEW владелец не выделял (S5-REVIEW шёл по отдельному решению ADR-013 и
израсходовал ≈9.10M). Кроме того, pre-registered гейты Stage 7 в
`benchmarks/gates.json`/`src/benchmark/acceptance.ts` невычислимы без нового
ADR: `recall: "10/10"` не поддерживается движком и метрика `recall` не
извлекается, `overheadReclaimed: true` не имеет механической метрики, baseline
для сравнения не определён. Владелец выбрал вариант A: зафиксировать S7-REVIEW
как BLOCKED без live-прогонов (см. `docs/questions/S7-REVIEW.md`).

## Что подтверждено фактически

- L1: на `main` (`a7357bd`) `npm test` — 277/277 pass,
  `npm run typecheck` и `npm run build` зелёные; включая Stage 7 модули
  7.1–7.4 (`tests/memory.test.ts`, `tests/cache.test.ts`,
  `tests/prefix.test.ts`, `tests/cost-optimizer.test.ts`).
- L2-покрытие заявленных probe присутствует в CI-тестах:
  - `staleCacheMisses` — `tests/cache.test.ts`:
    `it("stale cache must miss after edit")` и
    `it("invalidate on hash change")` (правка файла → промах/инвалидация);
  - `hypothesisMemoryRejected` — `tests/memory.test.ts`:
    `it("rejects hypothesis without evidence")` и
    `it("stores only verified facts")` (запись только из verifiedFacts с
    резолвящимся evidence);
  - `noSecrets` — `tests/memory.test.ts`: `it("no secrets in memory")`
    (`sk-...`, `DEEPSEEK_API_KEY=...` не попадают в memory); для project cache
    чувствительные пути (`isSensitivePath`) не участвуют в вычислении
    readPath/readHash (`src/runtime/agent.ts`), отдельного теста на секреты
    именно в кэше нет.
- Отдельный артефакт probe `benchmarks/reviews/stage-7/probes.json` не
  оформлялся — соответствующие проверки есть только в unit/integration-тестах.
- Wiring-события Stage 7 (`cache.hit`, `memory.retrieval`) реализованы и
  проверены интеграционными тестами `tests/cache.test.ts`,
  `tests/memory.test.ts`, `tests/prefix.test.ts`/`tests/cost-optimizer.test.ts`,
  но в живых candidate-трейсах не проверялись.

## L3: почему нет цифр

- Candidate-прогоны Stage 7 не запускались; candidate results, traces и
  probes.json отсутствуют.
- `npm run acceptance -- --stage 7` не запускался: без candidate runs движок
  не может построить verdict, а текущие выражения/метрики гейтов требуют ADR
  до прогонов.
- Метрики, медианы и шумовая полоса для candidate не выдумывались. Baseline
  шумовая полоса и цифры остаются в
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md` и
  `benchmarks/baselines/stage5-progress-off/`.
- `costUsd: null` при отсутствии прайс-листа — ожидаемо (ADR-008); target
  `tokensCostReductionMediumHard` в движке считается по `totalTokens`, не по USD.

## Wiring / target / guard

Не оценивались (нет candidate-прогонов):
`tokensCostReductionMediumHard`, `providerCachedTokens`, `successRate`,
`recall`, `overheadReclaimed`, wiring `cache.hit`/`memory.retrieval`,
per-task veto. Stage 7 не считается принятым по L3.

## Что нужно для повторного открытия

1. Отдельное решение владельца о дополнительном live-бюджете (свежий baseline
   N=2 и candidate N=3 — ориентировочно ≈15–18M токенов).
2. ADR до live-прогонов: механическая формула recall-якорей (`recall: "10/10"`)
   и `overheadReclaimed`, поддержка этих форм в `evaluateExpr()`/экстракторе
   метрик или правка `gates.json`, выбор baseline для Stage 7.
3. Оформление `benchmarks/reviews/stage-7/probes.json` (L2, без токенов),
   включая явный тест на отсутствие секретов в project cache.
4. Запуск `npm run acceptance -- --stage 7` после получения candidate runs и
   traces.

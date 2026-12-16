# Вопрос / блокер — S7-REVIEW (Stage 7 Review)

**Статус: RESOLVED как BLOCKED — владелец выбрал вариант A (без live-прогонов,
расход сверх предохранителя не выполняется).**

## Resolution (вариант A)

- S7-REVIEW закрыт как BLOCKED: L3 live-прогоны не запускались, Stage 7 не
  считается принятым по L3.
- Зафиксирован отчёт-заглушка с фактами блокера:
  `benchmarks/reviews/stage-7/REPORT.md` (без выдуманных метрик и без
  фальшивого verdict).
- Указатель `STAGE7-TASKS.md:59` удалён из `STATUS-P1.md`; блокер остаётся
  в `docs/IMPLEMENTATION_STATUS.md` и в этом файле.
- ADR по гейтам Stage 7, `probes.json` и возможный дополнительный live-бюджет —
  отдельным решением/пунктом.

## Что требует пункт

`STAGE7-TASKS.md:59` (S7-REVIEW) требует по протоколу приёмки
(`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe (L2): правка файла → кэш обязан промахнуться (stale = блокирующий баг);
  запись из гипотезы без evidence → отклонена; секреты не в памяти/кэше.
- Target (L3): Tokens/Cost ≥15% ↓ на Medium+Hard; provider-reported cached
  tokens ↑ относительно baseline.
- Guard (L3): Success Rate parity в шумовой полосе; recall-якоря 10/10;
  накладные расходы S3/S4 отыграны.
- Wiring (L3): `cache.hit`, `memory.retrieval` в candidate-трейсах.
- Артефакт: `benchmarks/reviews/stage-7/REPORT.md` с фактическими цифрами и
  шумовой полосой; все probe зелёные; PR `--no-ff`; L3 не запускать при
  красном L2; лимиты и secret-scan — по `AGENTS.md`.

## Проверенные факты

### Очередь и L1/L2

- Актуальный указатель `STATUS-P1.md` ведёт на `STAGE7-TASKS.md:59`
  (S7-REVIEW); пункты 7.1–7.4 уже реализованы и слиты в `main`
  (`a7357bd`, PR #16).
- На текущем `main` (`a7357bd`): `npm test` — 277/277 pass,
  `npm run typecheck` и `npm run build` зелёные.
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

### Бюджет live-прогонов

- Пре-регистрированный предохранитель `AGENTS.md` — не более 10M токенов;
  по `docs/questions/S3-REVIEW.md`/`S4-REVIEW.md`/`S6-REVIEW.md` он уже
  израсходован (≈9.7M/10M) на baseline `v0.2.0-stage2`.
- Для S5-REVIEW владелец отдельно выделял бюджет (ADR-013); фактический расход
  S5 — ≈9.10M токенов (baseline 6.08M включая ENOSPC-попытки, candidate 3.02M).
- На S7-REVIEW дополнительный live-бюджет не выделялся. Полный N=3
  candidate-прогон 9 задач по факту S5/историческому baseline требует
  ≈9–10M+ токенов; для guard `parity within noise` нужен double baseline в
  том же окне (N=2 ≈6–7M) либо явное решение использовать существующий
  `benchmarks/baselines/stage5-progress-off` (окно Stage 5, временной разрыв).
- `AGENTS.md`: перед новым live-прогоном считать остаток; при остатке ниже
  порога плана — STOP/эскалация. Live-прогоны не мокать, пороги post-hoc не
  менять.

### Блокеры pre-registered Stage 7 гейтов/метрик (до live-прогонов)

Текущие `benchmarks/gates.json` и `src/benchmark/acceptance.ts` не позволяют
получить честный Stage 7 verdict даже при выделенном бюджете:

1. **`recall: "10/10"` не поддержан движком.** `evaluateExpr()` принимает только
   числа, `baseline`, `baseline*factor`, `parity within noise`, `not collapsed`;
   строка `"10/10"` → FAIL `unsupported gate expression "10/10"`. Кроме того,
   метрика `recall` отсутствует в `BenchmarkMetrics`/`metrics.ts` (вернёт
   `null` → `metric unavailable`); механическое правило recall-якорей 10/10
   из `benchmarks/compaction-recall` не определено.
2. **`overheadReclaimed: true` невычислим.** Boolean-спека превращается в
   `>= 1`, но метрика `overheadReclaimed` нигде не вычисляется
   (`metricValue()` вернёт `null`). Не определено механическое правило
   «накладные расходы S3/S4 отыграны» (ср. `overheadBudget` для S3/S4 и
   финальный гейт `cost <= baseline`).
3. **Метрика `tokensCostReductionMediumHard`** вычисляется как reduction
   `totalTokens` по `medium+hard` (поддерживается движком), `providerCachedTokens`
   — `tokensCached` sum (`>baseline` поддерживается).
4. **Probe-артефакт не оформлен.** Нужны `probes.json` с тремя булевыми probe
   (L2, без live-токенов).
5. **Wiring требует событий в candidate-трейсах.** `cache.hit` эмитится при
   попадании кэша, `memory.retrieval` — при наличии записи памяти/error fix;
   без live-прогона их наличие в candidate-трейсах не доказать. Это зависимость
   от L3, не блокер гейта.
6. **Не определён baseline для Stage 7.** `scripts/acceptance.ts` по умолчанию
   берёт первый baseline с `run-1`/`run-2` (`stage5-progress-off`, снят
   16.12.2026 с `--progress off` до Stage 6–7), а протокол требует double
   baseline в том же окне. Нужно явно зафиксировать, что считать baseline
   Stage 7 (исторический `stage5-progress-off` или свежий ablation с
   выключенными Stage 6–7).

## Вопрос

Как поступить с S7-REVIEW при исчерпанном общем live-бюджете и
неопределённых/невычислимых гейтах Stage 7?

## Варианты

- **A (рекомендую).** Зафиксировать S7-REVIEW как BLOCKED (без live L3) —
  не расходовать токены сверх предохранителя; оформить отчёт-заглушку
  `benchmarks/reviews/stage-7/REPORT.md` с фактами блокеров (L2 probes +
  L1/L2 зелёные, L3 не выполнялся), обновить `docs/IMPLEMENTATION_STATUS.md`
  и снять указатель из `STATUS-P1.md`, по аналогии с S3/S4/S6-REVIEW.
  Stage 7 не считается принятым по L3.
- **B.** Принять ADR-014 до live-прогонов (механическая формула recall-якорей
  и `overheadReclaimed`, поддержка `10/10`/boolean в движке или правка
  `gates.json`, выбор baseline Stage 7), оформить `probes.json`, выделить
  дополнительный live-бюджет на свежий baseline N=2 и candidate N=3
  (≈15–18M токенов), затем выполнить L3 и записать
  `benchmarks/reviews/stage-7/REPORT.md`.
- **C.** Ограниченный L3-прогон (например, только Hard/меньше N) как
  информационный, не как приёмка этапа — не соответствует `ACCEPTANCE.md`
  (N=3, все задачи, медиана, двойной baseline).

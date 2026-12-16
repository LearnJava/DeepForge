# Вопрос / блокер — S6-REVIEW (Stage 6 Review)

**Статус: RESOLVED как BLOCKED — владелец выбрал вариант A (без live-прогонов,
расход сверх предохранителя не выполняется).**

## Resolution (вариант A)

- S6-REVIEW закрыт как BLOCKED: L3 live-прогоны не запускались, Stage 6 не
  считается принятым по L3.
- Зафиксирован отчёт-заглушка с фактами блокера:
  `benchmarks/reviews/stage-6/REPORT.md` (без выдуманных метрик и без
  фальшивого verdict).
- Указатель `STAGE6-TASKS.md:69` удалён из `STATUS-P1.md`; блокер остаётся
  в `docs/IMPLEMENTATION_STATUS.md` и в этом файле.
- L2-probe, ADR по гейтам Stage 6 и возможный дополнительный live-бюджет —
  отдельным решением/пунктом.

## Что требует пункт

`STAGE6-TASKS.md:69` (S6-REVIEW) требует по протоколу приёмки
(`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe (L2): LSP недоступен → fallback без падения; правка файла →
  индекс/кэш инвалидирован; `shouldReread` блокирует повторное чтение в
  трейсе.
- Target (L3): tool calls до подтверждённой первопричины ↓ на Hard
  (разметка из TaskState, не из текста модели); `filesRead` ↓.
- Guard (L3): success на Hard не ↓; время построения индекса на Lumen
  ≤ бюджета; токены не ↑.
- Wiring (L3): `symbolQuery`, `file.cache_hit` в candidate-трейсах.
- Артефакт `benchmarks/reviews/stage-6/REPORT.md` с фактическими цифрами и
  шумовой полосой; все probe зелёные; PR в `main`.

## Проверенные факты

### Очередь и L1/L2

- Актуальный указатель `STATUS-P1.md` ведёт на `STAGE6-TASKS.md:69`
  (S6-REVIEW); пункт 3.5 Repository Map уже реализован и слит в `main`
  (коммит `197b429`).
- L1/L2 на текущем `main` (`4c4da19`): `npm test` — 255/255 pass,
  `npm run typecheck` и `npm run build` зелёные; тесты 6.1–6.5 покрывают
  Symbol Index, Dependency Graph, Test-to-Source Map, LSP fallback/read-only
  и Tool Selector/`shouldReread`.
- Отдельный артефакт probe `benchmarks/reviews/stage-6/probes.json`
  (`lspFallback`, `indexInvalidation`, `shouldRereadBlocks`) не оформлялся;
  соответствующие проверки есть только в unit/integration-тестах.

### Бюджет live-прогонов

- Пре-регистрированный предохранитель `AGENTS.md` — не более 10M токенов;
  по `docs/questions/S3-REVIEW.md`/`S4-REVIEW.md` он уже израсходован
  (≈9.7M/10M) на baseline `v0.2.0-stage2`.
- Для S5-REVIEW владелец отдельно выделил ≈6–7M на свежий baseline и ≈10M
  на candidate (`docs/questions/S5-REVIEW.md`, ADR-013). Фактический расход
  S5 — ≈9.10M (baseline 6.08M включая 2.06M на ENOSPC-попытки, candidate
  3.02M).
- На S6-REVIEW дополнительный live-бюджет не выделялся. Полный N=3
  candidate-прогон 9 задач по факту S5 ≈3M (неудачные ранние остановки) и по
  историческому baseline ≈3.1–3.5M за прогон, то есть N=3 требует ≈9–10M+;
  ещё нужен baseline в том же окне (N=2 ≈6–7M) для шумовой полосы.
- `AGENTS.md`: перед новым live-прогоном считать остаток; при остатке ниже
  порога плана — STOP/эскалация. Live-прогоны не мокать, пороги post-hoc не
  менять.

### Блокеры pre-registered Stage 6 гейтов/метрик (до live-прогонов)

Текущие `benchmarks/gates.json` и `src/benchmark/acceptance.ts` не позволяют
получить честный Stage 6 verdict даже при выделенном бюджете:

1. **Targets используют недопустимую форму выражения.** В `gates.json`:
   `toolCallsToRootCause: "<stage5"` и `filesRead: "<stage5"`.
   `evaluateExpr()` поддерживает только `baseline`, `baseline*factor` и число;
   `<stage5` гарантированно вернёт FAIL `unsupported gate expression`.
2. **Метрики отсутствуют в экстракторе.** `BenchmarkMetrics`/`metrics.ts` не
   вычисляют `toolCallsToRootCause` и `indexTime`; `metricValue()` вернёт
   `null` → FAIL. Не определено механическое правило «tool calls до
   подтверждённой первопричины» из TaskState (не из текста модели), а также
   что считать `indexTime` (построение Symbol Index на Lumen).
3. **Guard `indexTime: "<=budget"` — не число.** Литерал `budget` не
   поддерживается `evaluateExpr()`, числового бюджета нет ни в
   `gates.json`, ни в плане; порог можно задать только новым ADR до прогонов.
4. **Probe-артефакт не оформлен.** Нужны `probes.json` с тремя булевыми
   probe (L2, без live-токенов), полученные из существующих тестов/скрипта.
5. **Wiring требует событий в candidate-трейсах.** `symbolQuery` эмитится
   только при symbol-scoped read, `file.cache_hit` — при повторном чтении
   неизменённого файла; без live-прогона их наличие не доказать. Это не
   блокер гейта, а зависимость от L3.
6. **Не определено сравнение baseline.** `gates.json` Stage 6 ссылается на
   `<stage5`, но `scripts/acceptance.ts` по умолчанию берёт первый baseline из
   `benchmarks/baselines/` (`stage5-progress-off` — это baseline с
   `--progress off`, не candidate Stage 5); нужно явно зафиксировать, какой
   набор считается baseline для Stage 6 (исторический `stage5-progress-off`,
   candidate Stage 5 из `benchmarks/reviews/stage-5/runs` или свежий ablation
   с выключенным Stage 6 в том же окне).

## Вопрос

Как поступить с S6-REVIEW при исчерпанном общем live-бюджете и
неопределённых/невычислимых гейтах Stage 6?

## Варианты

- **A (рекомендую).** Зафиксировать S6-REVIEW как BLOCKED (без live L3) —
  не расходовать токены сверх предохранителя; оформить отчёт-заглушку
  `benchmarks/reviews/stage-6/REPORT.md` с фактами блокеров (L2 probes +
  L1/L2 зелёные, L3 не выполнялся), обновить `docs/IMPLEMENTATION_STATUS.md`
  и снять указатель из `STATUS-P1.md`, по аналогии с S3-REVIEW и S4-REVIEW.
  Stage 6 не считается принятым по L3.
- **B.** Принять ADR-014 до live-прогонов (механическая формула
  `toolCallsToRootCause` из TaskState, определение и числовой порог
  `indexTime`, форма `<stage5`/выбор baseline для Stage 6, правка
  `gates.json`), оформить `probes.json`, выделить дополнительный live-бюджет
  на свежий baseline N=2 и candidate N=3 (≈16–18M токенов), затем выполнить
  L3 и записать `benchmarks/reviews/stage-6/REPORT.md`.
- **C.** Ограниченный L3-прогон (например, только Hard/меньше N) как
  информационный, не как приёмка этапа — не соответствует `ACCEPTANCE.md`
  (N=3, все задачи, медиана, двойной baseline).

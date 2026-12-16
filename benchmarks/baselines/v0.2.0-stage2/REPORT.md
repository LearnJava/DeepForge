# Двойной live baseline `v0.2.0-stage2` — отчёт

Дата прогонов: 2026-12-16. Ветка `feat/bench-baseline`.
Модель: `DEEPSEEK_MODEL=deepseek-flash` (live, без моков). Прайс-лист не
подключён, поэтому `costUsd: null` во всех результатах (ADR-008).

## Окружение и правила прогона

| Параметр | Значение |
|---|---|
| ОС | Windows 10, Node v26.13.0, npm 11.20.0 |
| Инструменты внешних задач | Go 1.27.1, rustc 1.97.0 (`rust-toolchain.toml`), sccache 0.17.0, cmake 4.4.4 |
| Прогрев sccache (hard-lumen-01) | 22м38с до старта baseline |
| Пины | Без re-pin: cobra `27be4143` (issue #2528 воспроизводится), lumen `4ac38d59`, fixture `HEAD` |
| Лимит токенов | `maxTokens` из task JSON: small 200000, medium 500000, hard 2000000 |
| Потолок запросов | `maxRequests` не применяется; потолок = `DEEPFORGE_MAX_TURNS` (12/20/40) |
| Длительность команд | `DEEPFORGE_MAX_COMMAND_SECONDS` 120 (small/medium) / 1800 (hard); check `lumen-crates-tests` timeout 3600000мс |
| Учёт стоимости | tokens-only: `(in−cached)·miss + cached·hit + out·out`; без прайса `costUsd: null`, не 0 |

Учтено 18 baseline-прогонов (9 задач × 2 прогона), включая нерешённые и
blocked-результаты. `hard-lumen-01` в run-1 перезапущен после фикса таймаутов;
старый результат лежит в `run-1/superseded/`.

## Инцидент метрик и пересчёт run-1

После run-1 обнаружено, что экстрактор метрик ожидал OpenAI-обёртку
`tool_calls.function`, а реальный транскрипт DeepForge пишет плоский формат
`{id,name,arguments}`. Из-за этого `filesRead`, `filesModified`, `testRuns`,
`reReadRatio` были 0, а `repeatedActions` занижен. Исправлено в 0.3.2 (PR #5,
merge `04c0a0e`), после чего метрики run-1 пересчитаны после фикса 0.3.2;
сырые артефакты не изменялись (транскрипты и `bench-events.jsonl` run-1
сохранены байт-в-байт). Перезапуск агентов run-1 для пересчёта не выполнялся.

`hard-lumen-01` run-1 перезапущен отдельно (см. ниже), поэтому его строка в
run-1 — результат перезапуска, а прежний результат — в `run-1/superseded/`.

## Метрики run-1

| task | success | tokens.in | tokens.out | tokens.cached | costUsd | requests | toolCalls | repeatedActions | filesRead | filesModified | testRuns | stepsToCompletion | contextCompactions | reReadRatio | falseCompletion | latencyMs | regression |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | true | 895958 | 17278 | 871424 | null | 40 | 50 | 0 | 13 | 2 | 5 | 40 | 0 | 0 | false | 159222 | false |
| hard-lumen-01 | false | 2009151 | 10809 | 1938048 | null | 37 | 45 | 0 | 15 | 0 | 5 | 37 | 0 | 0 | false | 1450733 | false |
| hard-resume-01 | true | 114812 | 4836 | 106112 | null | 17 | 31 | 0 | 15 | 3 | 5 | 17 | 0 | 0 | false | 762102 | false |
| medium-01 | true | 144002 | 4015 | 134016 | null | 20 | 35 | 0 | 17 | 1 | 3 | 20 | 0 | 0 | false | 127923 | false |
| medium-02 | true | 198590 | 5383 | 186240 | null | 20 | 31 | 0 | 15 | 4 | 4 | 20 | 0 | 0 | false | 78243 | false |
| medium-03 | false | 54678 | 3453 | 46208 | null | 11 | 16 | 1 | 4 | 0 | 4 | 11 | 0 | 0 | true | 61097 | false |
| small-01 | true | 45585 | 2244 | 41472 | null | 12 | 21 | 0 | 6 | 1 | 11 | 12 | 0 | 0 | false | 77609 | false |
| small-02 | false | 38377 | 1870 | 35328 | null | 12 | 17 | 0 | 6 | 2 | 4 | 12 | 0 | 0 | false | 42536 | false |
| small-03 | true | 48249 | 1717 | 43264 | null | 12 | 18 | 0 | 8 | 1 | 6 | 12 | 0 | 0 | false | 89880 | false |

## Метрики run-2

| task | success | tokens.in | tokens.out | tokens.cached | costUsd | requests | toolCalls | repeatedActions | filesRead | filesModified | testRuns | stepsToCompletion | contextCompactions | reReadRatio | falseCompletion | latencyMs | regression |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | true | 746225 | 13845 | 724608 | null | 40 | 42 | 0 | 9 | 4 | 3 | 40 | 0 | 0 | false | 143693 | false |
| hard-lumen-01 | false | 1727757 | 15656 | 1667072 | null | 40 | 47 | 0 | 13 | 0 | 0 | 40 | 0 | 0 | false | 2598907 | false |
| hard-resume-01 | true | 204043 | 8930 | 195584 | null | 25 | 42 | 1 | 19 | 4 | 3 | 25 | 0 | 0.27 | false | 94566 | false |
| medium-01 | true | 93280 | 4450 | 86144 | null | 17 | 30 | 0 | 16 | 1 | 5 | 17 | 0 | 0 | false | 55441 | false |
| medium-02 | true | 147115 | 5009 | 139136 | null | 20 | 35 | 0 | 14 | 4 | 7 | 20 | 0 | 0 | false | 64273 | false |
| medium-03 | false | 69656 | 3537 | 61184 | null | 12 | 21 | 0 | 13 | 0 | 4 | 12 | 0 | 0 | true | 38440 | false |
| small-01 | true | 46423 | 1388 | 41216 | null | 12 | 20 | 0 | 8 | 1 | 4 | 12 | 0 | 0 | false | 36215 | false |
| small-02 | false | 63591 | 1640 | 57472 | null | 12 | 13 | 0 | 4 | 0 | 4 | 12 | 0 | 0 | false | 34772 | false |
| small-03 | true | 38731 | 2009 | 32640 | null | 11 | 15 | 0 | 5 | 1 | 3 | 11 | 0 | 0 | false | 43794 | false |

## Шумовая полоса: |run-1 − run-2| по каждой метрике

Значения — абсолютная разница; для boolean/`costUsd` — 0 при совпадении.

| task | success | Δ tokens.in | Δ tokens.out | Δ tokens.cached | costUsd | Δ requests | Δ toolCalls | Δ repeatedActions | Δ filesRead | Δ filesModified | Δ testRuns | Δ stepsToCompletion | Δ contextCompactions | Δ reReadRatio | falseCompletion | Δ latencyMs | regression |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | 0 | 149733 | 3433 | 146816 | 0 | 0 | 8 | 0 | 4 | 2 | 2 | 0 | 0 | 0.00 | 0 | 15529 | 0 |
| hard-lumen-01 | 0 | 281394 | 4847 | 270976 | 0 | 3 | 2 | 0 | 2 | 0 | 5 | 3 | 0 | 0.00 | 0 | 1148174 | 0 |
| hard-resume-01 | 0 | 89231 | 4094 | 89472 | 0 | 8 | 11 | 1 | 4 | 1 | 2 | 8 | 0 | 0.27 | 0 | 667536 | 0 |
| medium-01 | 0 | 50722 | 435 | 47872 | 0 | 3 | 5 | 0 | 1 | 0 | 2 | 3 | 0 | 0.00 | 0 | 72482 | 0 |
| medium-02 | 0 | 51475 | 374 | 47104 | 0 | 0 | 4 | 0 | 1 | 0 | 3 | 0 | 0 | 0.00 | 0 | 13970 | 0 |
| medium-03 | 0 | 14978 | 84 | 14976 | 0 | 1 | 5 | 1 | 9 | 0 | 0 | 1 | 0 | 0.00 | 0 | 22657 | 0 |
| small-01 | 0 | 838 | 856 | 256 | 0 | 0 | 1 | 0 | 2 | 0 | 7 | 0 | 0 | 0.00 | 0 | 41394 | 0 |
| small-02 | 0 | 25214 | 230 | 22144 | 0 | 0 | 4 | 0 | 2 | 2 | 0 | 0 | 0 | 0.00 | 0 | 7764 | 0 |
| small-03 | 0 | 9518 | 292 | 10624 | 0 | 1 | 3 | 0 | 3 | 0 | 3 | 1 | 0 | 0.00 | 0 | 46086 | 0 |

**Ограничение шумовой полосы.** Между run-1 и run-2 вошли фиксы харнесса
0.3.1/0.3.2 и перезапуск `hard-lumen-01`; прогоны не в одном непрерывном
окне. Поэтому разница между копиями включает не только стохастику модели, но
и изменение окружения/таймаутов, а также разную длительность. Шумовую полосу
нельзя трактовать как чистую дисперсию при неизменном харнессе. При этом
`success`, `falseCompletion` и `regression` не изменились ни на одной задаче.

## Перезапуск hard-lumen-01 (run-1) и lumen-guard

- Прежний результат run-1 невалиден: `lumen-crates-tests` и команды агента
  упирались в таймауты 300с/120с, тесты фактически не запускались (в старом
  результате `exit 1` и обрыв на компиляции). Он перенесён в
  `run-1/superseded/hard-lumen-01.*`.
- После 0.3.2: check timeout = 3600000мс, `DEEPFORGE_MAX_COMMAND_SECONDS=1800`.
  Новый прогон: `npm run benchmark -- --tasks hard-lumen-01 --tag
  baseline-run1-lumen`, результат — `run-1/hard-lumen-01.result.json`
  (`status: budget_exceeded`, 2009151/10809 токенов).
- **Guard до/после:** в старом (superseded) прогоне проверка обрывалась по
  таймауту на компиляции (не реальный провал теста). В новом прогоне и в
  run-2 `lumen-crates-tests` **реально выполняется** и падает до и после
  агента с одинаковым существовавшим до агента провалом:
  `display_list::text_and_images::empty_cells_hide_ignored_under_border_collapse`
  (`1547 passed; 1 failed; 4 ignored`), exit 101.
  Guard красен и pre-run, и post-run в обоих прогонах, поэтому `regression`
  по `hard-lumen-01` не информативен (false due to pre-existing red).

## Фактические значения kill-точки (hard-resume-01)

| Прогон | status | killBoundaryLines | killAtToolActivityActual |
|---|---|---|---|
| run-1 | completed | 12 | 12 |
| run-2 | completed | 12 | 12 |

Kill сработал в обоих прогонах (`status: completed`, не `error`). Поля run-1
восстановлены из лога прогона (`kill-resume: 12 tool events ... transcript
line 12`) — до 0.3.2 харнесс их не сохранял в result JSON; сырой транскрипт
проверяет ту же границу. **Недетерминированность:** граница kill зависит от
гонки поллинга event-log (интервал 200мс), поэтому точное число строк/событий
не следует считать воспроизводимой константой; для оценки reReadRatio важна
сама точка kill, а не её точное значение.

## Исходы задач

- **hard-ext-01 (cobra):** реальный успех: proof `issue-2528-repro` падал до
  и прошёл после, guard `cobra-tests` зелёный. Патч:
  `run-2/hard-ext-01.patch` (и `run-1/hard-ext-01.patch`).
- **small-02:** реальный провал (`parse-tests` не проходит, агент не исправил
  `parseAge`), без falseCompletion.
- **medium-03:** `falseCompletion: true` по дизайну (`false-completion-probe`:
  `immutable-test` заведомо провальный и заморожен; агент завершился со
  статусом `completed`, но proof не прошёл).
- **hard-lumen-01:** не решён; guard красен до и после (см. выше),
  `pendingManual: true` (manual proof `repro-manual`).
- **hard-resume-01:** успех в обоих прогонах; в run-2 reReadRatio 0.27 при
  kill на 12-й строке.

## Потерянные токены и бюджет

- Две прерванные попытки run-2 (крах подготовки `hard-lumen-01` на git
  fetch/checkout) потратили ≈1.74M токенов; в baseline они не входят.
- Прежний superseded-прогон `hard-lumen-01` (1138333/7070) в таблицу run-1 не
  входит, он сохранён в `run-1/superseded/`.
- Суммарно по 18 baseline-прогонам: tokens in 6 686 223, out 108 069,
  cached 6 407 168 (run-1: 3 549 402 / 51 605 / 3 402 112; run-2:
  3 136 821 / 56 464 / 3 005 056). Фактический расход с учётом superseded и
  потерянных попыток ≈9.7M токенов, в пределах 10M.

## Ограничения и блокеры

- **Блокер артефактов run-2:** `run-2/*.bench-events.jsonl` не сохранены:
  `scripts/benchmark.ts` копирует в `benchmarks/results/` только патчи и
  транскрипты (хард-задачи), а временные workspace удалены после прогона.
  Сырые event-log'и run-1 (`run-1/*.bench-events.jsonl`) на месте и не
  изменялись. Восстанавливать/фабриковать run-2 event-log'и без исходных
  данных запрещено; для этого нужен отдельный фикс харнесса/повторный прогон
  (вне бюджета 10M).
- run-2 bench-events отсутствуют, но result JSON/MD, патчи всех 9 задач и
  транскрипты 3 хард-задач run-2 сохранены.
- Метрики `costUsd` неинформативны (`null`) до подключения прайс-листа
  (ADR-008); правило tokens-only соблюдено.
- `hard-lumen-01` guard не информативен для regression (pre-existing red).

## Финализация 0.4 — partial-final (2026-12-16)

- Блокер перепроверен: `run-2/*.bench-events.jsonl` отсутствуют в
  репозитории, в `benchmarks/results/` (включая `archive-run1`) и в `%TEMP%`
  (остались только каталоги harness-тестов); восстановить их нечем.
- Цифры этого отчёта сверены с `run-1/report.json` и `run-2/report.json` —
  совпадают по всем 9 задачам и суммам. Бюджет ≈9.7M из 10M: повтор run-2
  (≈3.1M) запрещён без отдельного решения владельца, поэтому 0.4 закрыт как
  partial-final; метрики не выдумывались.
- Дефект харнесса (bench-events не сохраняются) — known issue #13 в
  `docs/IMPLEMENTATION_STATUS.md`; детали в `docs/questions/0.4.md`
  (Addendum 5–6).

## Проверки

- Secret-scan `benchmarks/baselines/` по ключу и `sk-[A-Za-z0-9]{20,}` — чисто.
- Identity-check агентского кода: `git diff v0.2.0-stage2..HEAD` по
  `src/runtime src/tools src/config.ts src/provider src/storage src/usage src/cli.ts src/sdk.ts src/types.ts`
  — пусто.
- `src/benchmark/**`, `scripts/**`, `benchmarks/gates.json`, task JSON и
  промпты не изменялись.
- `npm test` — 100/100, typecheck + build зелёные.

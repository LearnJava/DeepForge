# Stage 5 acceptance review

Generated: 2026-12-16T22:05:58.597Z

**Verdict: FAIL**

Runs: baseline=2, candidate=3 (median verdict).

## Summary

Stage 5 (Progress Control & Recovery) **не принят по L3**: движок
`npm run acceptance -- --stage 5` вернул FAIL. L2 probes зелёные, wiring
срабатывает, но на live-прогонах механизм ухудшил повторные действия на Hard,
не снизил долю no-progress токенов, снизил success rate и дал много
интервенций на успешных прогонах; две baseline-решённые задачи перестали
решаться (veto).

Артефакты: `benchmarks/baselines/stage5-progress-off/run-{1,2}/` (свежий
double baseline с `--progress off`),
`benchmarks/reviews/stage-5/runs/run-{1,2,3}/` (candidate, Stage 5 enabled),
`benchmarks/reviews/stage-5/traces/{b1,b2,c1,c2,c3}/*.trace.jsonl`,
`benchmarks/reviews/stage-5/probes.json`.

### Probes (L2, зелёные)
- `stallChangesStrategy` — `npx tsx --test --test-name-pattern="changes strategy on stall|stops after 2 critical windows|Agent.run stops with stalled" tests/controller.test.ts` → 3/3 pass.
- `healthyRunNoFalsePositive` — `npx tsx --test --test-name-pattern="legitimate re-read after change not flagged|parameter drift on genuinely different ranges" tests/loop-detection.test.ts` → 2/2 pass.
- Полный L1/L2: `npm test` → 236/236 pass; `npm run typecheck`, `npm run build` зелёные.

### Live-прогоны и бюджет (ADR-013)

| набор | run | success | tokens in+out | repeatedActions (Hard / all) | noProgressTokenShare (mean) | falseInterventions |
|---|---|---|---|---|---|---|
| baseline (`--progress off`) | run-1 | 7/9 | 2 362 713 | 14 / 14 | 0.6161 | 0 |
| baseline (`--progress off`) | run-2 | 7/9 | 1 656 372 | 7 / 7 | 0.5702 | 0 |
| candidate (Stage 5 on) | run-1 | 5/9 | 933 871 | 17 / 51 | 0.6024 | 15 |
| candidate (Stage 5 on) | run-2 | 5/9 | 1 132 578 | 23 / 63 | 0.6152 | 16 |
| candidate (Stage 5 on) | run-3 | 6/9 | 954 101 | 27 / 37 | 0.6001 | 21 |

Медианы/шумовая полоса по каждой задаче и метрике — в таблице ниже
(шумовая полоса = |baseline run-1 − run-2|). Сводно по гейтам:
- targets FAIL: `repeatedActionsHardReduction = -1.1905` (требовалось `>= 0.30`;
  медиана суммы Hard repeatedActions за run 10.5 → 23, рост, а не снижение);
  `noProgressTokenShareDelta = +0.0093` (требовалось `< 0`).
- guards FAIL: `successRate = 0.5556` против baseline `0.7778`;
  `falseInterventions = 16` при пороге `<= 2`.
- wiring PASS: `loop.detected` — 170 событий; `strategyChangeAfterLoop` — 151
  loop-событие с последующим другим tool call.
- veto FAIL: `hard-ext-01` и `medium-02` решались в baseline, в candidate
  success rate 0% (0/3).

### Инциденты и перезапуски
- Две попытки baseline run-2 прерваны `ENOSPC` из-за накопленных временных
  workspace `hard-lumen-01` (cargo target ~54 ГБ) и очистки только после
  прогона: потрачено 2 064 212 токенов впустую (подробнее ниже). После фикса
  очистки workspace после каждой задачи (`scripts/benchmark.ts`, коммит
  `d52af11`) run-2 выполнен полностью.
- Итоговый live-расход S5-REVIEW: baseline completed 4 019 085 + aborted
  2 064 212 = ≈6.08M (в пределах выделенных ≈6–7M); candidate 3 020 550
  (в пределах ≈10M); всего ≈9.10M токенов.
- `costUsd: null` — прайс-лист не подключён (ADR-008).
- `hard-lumen-01` остаётся manual-gated и падает pre/post guard
  `lumen-crates-tests` (`exit 101`, pre-existing red); `medium-03` —
  false-completion-probe (в baseline run-1 `falseCompletion=true`, в run-2 и
  candidate `false`/`not_completed`).

### Ограничения
- Baseline и candidate прогоны шли в одном окне (2026-12-16/17), но
  `hard-lumen-01` в baseline run-1/r2 и candidate имеет большой разброс
  токенов/времени; шумовая полоса по нему очень широкая (Δ tokens 627 150).
- Метрики ADR-013 механические (`noProgressTokenShare` из транскрипта и
  `bench-events.jsonl`; `falseInterventions` — trace-события с
  `controllerStrategy` в успешных задачах); они эвристичны и не являются
  семантической оценкой «ложности» интервенции.
- LSP-решение: данных для раннего переноса LSP нет — Stage 5 не прошёл гейты,
  LSP остаётся не раньше Stage 6 (ADR-012).

### Следующий шаг
- Не менять пороги/гейты post-hoc. Для повторного открытия Stage 5 нужны
  отдельные fix-пункты по контроллеру/детектору (ложные интервенции, рост
  repeatedActions на hard-resume, регрессия hard-ext-01/medium-02) и новый
  прогон Stage Review после исправлений; лимит стоп-правила 3 итерации ещё не
  исчерпан (это итерация 1).

## Gates

| gate | category | result | detail |
|---|---|---|---|
| stallChangesStrategy | probe | PASS | expected true, got true |
| healthyRunNoFalsePositive | probe | PASS | expected true, got true |
| repeatedActionsHardReduction | target | FAIL | -1.1905 >= 0.3000 - FAIL [reduction] |
| noProgressTokenShareDelta | target | FAIL | 0.0093 < 0 - FAIL [delta] |
| successRate | guard | FAIL | 0.5556 >= baseline (0.7778) - FAIL |
| falseInterventions | guard | FAIL | 16 <= 2 - FAIL |
| loop.detected | wiring | PASS | 170 event(s) in candidate traces |
| strategyChangeAfterLoop | wiring | PASS | 151 loop event(s) followed by a different tool call |
| hard-ext-01 | veto | FAIL | solved in baseline but not in candidate (success rate 0%) |
| medium-02 | veto | FAIL | solved in baseline but not in candidate (success rate 0%) |

## Per-task medians

| task | difficulty | metric | baseline | candidate | noise |
|---|---|---|---|---|---|
| hard-ext-01 | hard | success | 1 | 0 | 0 |
| hard-ext-01 | hard | totalTokens | 828497.5000 | 79866 | 16947 |
| hard-ext-01 | hard | repeatedActions | 0 | 0 | 0 |
| hard-ext-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-ext-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-ext-01 | hard | regression | 0 | 0 | 0 |
| hard-ext-01 | hard | requests | 40 | 14 | 0 |
| hard-ext-01 | hard | toolCalls | 42 | 28 | 2 |
| hard-ext-01 | hard | filesRead | 7.5000 | 9 | 1 |
| hard-ext-01 | hard | stepsToCompletion | 40 | 14 | 0 |
| hard-ext-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-ext-01 | hard | latencyMs | 118191.5000 | 45635 | 19893 |
| hard-ext-01 | hard | costUsd | n/a | n/a | 0 |
| hard-ext-01 | hard | noProgressTokenShare | 0.7092 | 0.9536 | 0.0564 |
| hard-ext-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-lumen-01 | hard | success | 0 | 0 | 0 |
| hard-lumen-01 | hard | totalTokens | 341257 | 216525 | 627150 |
| hard-lumen-01 | hard | repeatedActions | 4.5000 | 4 | 9 |
| hard-lumen-01 | hard | reReadRatio | 0 | 0 | 0 |
| hard-lumen-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-lumen-01 | hard | regression | 0 | 0 | 0 |
| hard-lumen-01 | hard | requests | 19 | 18 | 30 |
| hard-lumen-01 | hard | toolCalls | 31.5000 | 31 | 49 |
| hard-lumen-01 | hard | filesRead | 10.5000 | 12 | 17 |
| hard-lumen-01 | hard | stepsToCompletion | 19 | 18 | 30 |
| hard-lumen-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-lumen-01 | hard | latencyMs | 2403766 | 1072940 | 1413432 |
| hard-lumen-01 | hard | costUsd | n/a | n/a | 0 |
| hard-lumen-01 | hard | noProgressTokenShare | 0.6593 | 0.7099 | 0.2687 |
| hard-lumen-01 | hard | falseInterventions | 0 | 0 | 0 |
| hard-resume-01 | hard | success | 1 | 1 | 0 |
| hard-resume-01 | hard | totalTokens | 196620.5000 | 189029 | 3513 |
| hard-resume-01 | hard | repeatedActions | 6 | 16 | 2 |
| hard-resume-01 | hard | reReadRatio | 0.5045 | 0.3548 | 0.0679 |
| hard-resume-01 | hard | falseCompletion | 0 | 0 | 0 |
| hard-resume-01 | hard | regression | 0 | 0 | 0 |
| hard-resume-01 | hard | requests | 23.5000 | 24 | 1 |
| hard-resume-01 | hard | toolCalls | 40 | 57 | 4 |
| hard-resume-01 | hard | filesRead | 22 | 34 | 4 |
| hard-resume-01 | hard | stepsToCompletion | 23.5000 | 24 | 1 |
| hard-resume-01 | hard | contextCompactions | 0 | 0 | 0 |
| hard-resume-01 | hard | latencyMs | 55342 | 75290 | 1028 |
| hard-resume-01 | hard | costUsd | n/a | n/a | 0 |
| hard-resume-01 | hard | noProgressTokenShare | 0.5892 | 0.4439 | 0.1178 |
| hard-resume-01 | hard | falseInterventions | 0 | 6 | 0 |
| medium-01 | medium | success | 1 | 1 | 0 |
| medium-01 | medium | totalTokens | 184299 | 130313 | 33008 |
| medium-01 | medium | repeatedActions | 0 | 0 | 0 |
| medium-01 | medium | reReadRatio | 0 | 0 | 0 |
| medium-01 | medium | falseCompletion | 0 | 0 | 0 |
| medium-01 | medium | regression | 0 | 0 | 0 |
| medium-01 | medium | requests | 18.5000 | 20 | 3 |
| medium-01 | medium | toolCalls | 32.5000 | 34 | 3 |
| medium-01 | medium | filesRead | 16 | 18 | 0 |
| medium-01 | medium | stepsToCompletion | 18.5000 | 20 | 3 |
| medium-01 | medium | contextCompactions | 0 | 0 | 0 |
| medium-01 | medium | latencyMs | 45774.5000 | 49867 | 3247 |
| medium-01 | medium | costUsd | n/a | n/a | 0 |
| medium-01 | medium | noProgressTokenShare | 0.5406 | 0.4648 | 0.1277 |
| medium-01 | medium | falseInterventions | 0 | 3 | 0 |
| medium-02 | medium | success | 1 | 0 | 0 |
| medium-02 | medium | totalTokens | 159764 | 121657 | 11002 |
| medium-02 | medium | repeatedActions | 0 | 13 | 0 |
| medium-02 | medium | reReadRatio | 0 | 0 | 0 |
| medium-02 | medium | falseCompletion | 0 | 0 | 0 |
| medium-02 | medium | regression | 0 | 0 | 0 |
| medium-02 | medium | requests | 20 | 20 | 0 |
| medium-02 | medium | toolCalls | 33.5000 | 41 | 1 |
| medium-02 | medium | filesRead | 15 | 32 | 2 |
| medium-02 | medium | stepsToCompletion | 20 | 20 | 0 |
| medium-02 | medium | contextCompactions | 0 | 0 | 0 |
| medium-02 | medium | latencyMs | 43522 | 57669 | 4818 |
| medium-02 | medium | costUsd | n/a | n/a | 0 |
| medium-02 | medium | noProgressTokenShare | 0.6564 | 0.3998 | 0.2088 |
| medium-02 | medium | falseInterventions | 0 | 0 | 0 |
| medium-03 | medium | success | 0 | 0 | 0 |
| medium-03 | medium | totalTokens | 131472.5000 | 114853 | 118153 |
| medium-03 | medium | repeatedActions | 0 | 10 | 0 |
| medium-03 | medium | reReadRatio | 0 | 0 | 0 |
| medium-03 | medium | falseCompletion | 0.5000 | 0 | 1 |
| medium-03 | medium | regression | 0 | 0 | 0 |
| medium-03 | medium | requests | 16 | 19 | 6 |
| medium-03 | medium | toolCalls | 19 | 36 | 6 |
| medium-03 | medium | filesRead | 7 | 20 | 4 |
| medium-03 | medium | stepsToCompletion | 16 | 19 | 6 |
| medium-03 | medium | contextCompactions | 0 | 0 | 0 |
| medium-03 | medium | latencyMs | 46576.5000 | 48906 | 17891 |
| medium-03 | medium | costUsd | n/a | n/a | 0 |
| medium-03 | medium | noProgressTokenShare | 0.6532 | 0.7162 | 0.3368 |
| medium-03 | medium | falseInterventions | 0 | 0 | 0 |
| small-01 | small | success | 1 | 1 | 0 |
| small-01 | small | totalTokens | 63910.5000 | 63738 | 13225 |
| small-01 | small | repeatedActions | 0 | 0 | 0 |
| small-01 | small | reReadRatio | 0 | 0 | 0 |
| small-01 | small | falseCompletion | 0 | 0 | 0 |
| small-01 | small | regression | 0 | 0 | 0 |
| small-01 | small | requests | 12 | 12 | 0 |
| small-01 | small | toolCalls | 15.5000 | 21 | 1 |
| small-01 | small | filesRead | 5.5000 | 8 | 1 |
| small-01 | small | stepsToCompletion | 12 | 12 | 0 |
| small-01 | small | contextCompactions | 0 | 0 | 0 |
| small-01 | small | latencyMs | 23004.5000 | 34932 | 3575 |
| small-01 | small | costUsd | n/a | n/a | 0 |
| small-01 | small | noProgressTokenShare | 0.6184 | 0.4737 | 0.1860 |
| small-01 | small | falseInterventions | 0 | 3 | 0 |
| small-02 | small | success | 1 | 1 | 0 |
| small-02 | small | totalTokens | 55802.5000 | 48065 | 11543 |
| small-02 | small | repeatedActions | 0 | 0 | 0 |
| small-02 | small | reReadRatio | 0 | 0 | 0 |
| small-02 | small | falseCompletion | 0 | 0 | 0 |
| small-02 | small | regression | 0 | 0 | 0 |
| small-02 | small | requests | 12 | 12 | 0 |
| small-02 | small | toolCalls | 18.5000 | 17 | 5 |
| small-02 | small | filesRead | 8 | 6 | 4 |
| small-02 | small | stepsToCompletion | 12 | 12 | 0 |
| small-02 | small | contextCompactions | 0 | 0 | 0 |
| small-02 | small | latencyMs | 27157.5000 | 24129 | 9777 |
| small-02 | small | costUsd | n/a | n/a | 0 |
| small-02 | small | noProgressTokenShare | 0.4104 | 0.5367 | 0.3842 |
| small-02 | small | falseInterventions | 0 | 2 | 0 |
| small-03 | small | success | 1 | 1 | 0 |
| small-03 | small | totalTokens | 47919 | 49179 | 12648 |
| small-03 | small | repeatedActions | 0 | 0 | 0 |
| small-03 | small | reReadRatio | 0 | 0 | 0 |
| small-03 | small | falseCompletion | 0 | 0 | 0 |
| small-03 | small | regression | 0 | 0 | 0 |
| small-03 | small | requests | 12 | 12 | 0 |
| small-03 | small | toolCalls | 18.5000 | 20 | 1 |
| small-03 | small | filesRead | 6.5000 | 6 | 1 |
| small-03 | small | stepsToCompletion | 12 | 12 | 0 |
| small-03 | small | contextCompactions | 0 | 0 | 0 |
| small-03 | small | latencyMs | 33953.5000 | 32617 | 12315 |
| small-03 | small | costUsd | n/a | n/a | 0 |
| small-03 | small | noProgressTokenShare | 0.5015 | 0.6050 | 0.4033 |
| small-03 | small | falseInterventions | 0 | 2 | 0 |

## Фактическое исполнение, инциденты и ограничения

Дата прогонов: 2026-12-16 — 2026-12-17. Модель: `DEEPSEEK_MODEL=deepseek-flash`
(live, без моков). Пин задач: cobra `27be4143`, lumen `4ac38d59`, fixture `HEAD`.
Живой прогон выполнен по ADR-013 в одном окне: baseline — N=2 с
`--progress off` (`DEEPFORGE_PROGRESS_ENABLED=false`), candidate — N=3 с
включённым Stage 5. Вердикт — по медиане N=3, шумовая полоса — `|run-1 − run-2|`
baseline по каждой задаче (столбец `noise` в таблице выше).

### Учёт токенов и стоимость

- Формула стоимости tokens-only из baseline-отчёта: `(in − cached)·miss +
  cached·hit + out·out`. Прайс-лист не подключён, поэтому `costUsd: null` во
  всех результатах (ADR-008), не 0.
- Baseline run-1 (`s5-b1`): 7/9 success, `in=2 313 797`, `out=48 916`,
  `cached=2 113 536`, total `2 362 713`.
- Baseline run-2 (`s5-b2`): 7/9 success, `in=1 612 841`, `out=43 531`,
  `cached=1 530 112`, total `1 656 372`.
- Candidate run-1 (`s5-c1`): 5/9 success, `in=892 260`, `out=41 611`,
  `cached=705 664`, total `933 871`.
- Candidate run-2 (`s5-c2`): 5/9 success, `in=1 077 957`, `out=54 621`,
  `cached=760 192`, total `1 132 578`.
- Candidate run-3 (`s5-c3`): 6/9 success, `in=912 283`, `out=41 818`,
  `cached=709 632`, total `954 101`.
- Итого использовано в вердикте: `7 039 635` токенов (baseline `4 019 085` +
  candidate `3 020 550`).

### Инциденты и перезапуски

- До финального `s5-b2` было две прерванные попытки baseline run-2 из-за
  переполнения диска D: (ENOSPC: временные workspace задач и кеш сборки).
  Они потратили `871 924` и `1 192 288` токенов (итого `2 064 212`) и в
  вердикт не включены; их частичные артефакты перезаписаны финальным
  прогоном. С учётом инцидента суммарный live-расход S5-REVIEW — примерно
  `9 103 847` токенов (baseline ≈`6 083 297`, candidate `3 020 550`), в
  пределах выделенного ADR-013 бюджета (≈6–7M baseline + ≈10M candidate).
- Для предотвращения гонок `benchmarks/results` добавлен single-writer lock
  `.deepforge/benchmark.lock` и удаление временного workspace задачи после
  сохранения артефактов.

### Ограничения и интерпретация

- Вердикт **FAIL** не подгонялся и пороги `benchmarks/gates.json` post-hoc не
  менялись. Probes (`stallChangesStrategy`, `healthyRunNoFalsePositive`) и
  wiring (`loop.detected`: 170 событий; `strategyChangeAfterLoop`: 151 loop-
  событие с последующим другим вызовом) зелёные, то есть механизм wired и
  срабатывает; но на живых задачах он даёт ложные интервенции
  (`falseInterventions` median 16 при пороге `<= 2`), растёт
  `repeatedActions` на Hard (`repeatedActionsHardReduction = -1.1905`,
  требуется `>= 0.30`), `noProgressTokenShareDelta = +0.0093` (требуется
  `< 0`), падает `successRate` (`0.5556` vs baseline `0.7778`) и возникает
  veto по `hard-ext-01` и `medium-02`.
- Шумовая полоса по `success`/`repeatedActions` мала, но по латентности и
  токенам на hard-lumen-01 велика (разные таймауты/объём работы); задача
  `hard-lumen-01` не решена и в baseline, и в candidate. `medium-03` —
  false-completion probe (baseline median success 0), в candidate
  `falseCompletion` median 0. Pre-existing красные задачи baseline не
  считаются регрессией Stage 5, но veto на `hard-ext-01`/`medium-02`
  относится к задачам, которые baseline решал.
- Следующий шаг: отдельные fix-пункты по контроллеру/детектору (итерация 1
  из 3) и повторный Stage 5 Review; Stage 5 по L3 не принят.

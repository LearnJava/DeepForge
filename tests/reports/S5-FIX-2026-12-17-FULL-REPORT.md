# Stage 5 fix — ПОЛНЫЙ отчёт за 2026-12-17

**Репозиторий:** `github.com/LearnJava/DeepForge`, ветка `main`.
**Период:** 17.12.2026. **Итоговый статус Stage 5:** L3 FAIL (3 итерации),
STOP по стоп-правилу, P7 не запускался; блокер `docs/questions/S5-STOP.md`,
решение о пересмотре подхода — `docs/DECISIONS.md` ADR-016.

Этот пакет в `tests/reports/` — полнейшая сводка того, что тестировалось,
правилось и проверялось за день, плюс копии всех отчётов, артефактов-отчётов
и логов.

## 1. Что сделано (PR и коммиты)

| PR | Ветка | Что сделано |
|---|---|---|
| #21 | `fix/s5-measurement-and-harness` | P1: фиксированный workspace `BENCH_WS_<TASKID>`, сброс `<pinnedSHA> && checkout -- . && clean -fdx`, проброс build-env в child и acceptance-checks, шумовая полоса всех дельт (`|delta| > noise`), новые TaskState-формулы `noProgressTokenShare`/`falseInterventions`, observe-only `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED`, `gates.json` без плейсхолдеров (`observational` для noProgress), ADR-014, `--controller on/off` |
| #22 | `docs/s5-diagnosis` | P2: `benchmarks/reviews/stage-5/diagnosis.md` — таблица всех 170 `loop.detected`, точное условие `stalled` `hard-ext-01` (3/3), H1–H7, ранжированные причины |
| #23 | `docs/s5-ablation` | P3: аблация «детектор без контроллера» N=3 (`s5-ablate-b1/b2/b3`), вывод в diagnosis §5, ADR-015 (owner budget 30M), `benchmarks/fixtures/lumen-known-red.txt` |
| #24 | `fix/stage5-controller-stall` | P4.1: `stalled` только после исчерпания лестницы стратегий, `2×window` без прогресса, закрытого плана, compaction+replan и пустого следующего окна; `hard` окно 12; pending plan + budget не стопает |
| #25 | `fix/stage5-intervention-gate` | P4.2: гейт интервенций (progressScore за окно, ≥2 сигналов, новый file/fact/test, cooldown ≥5, лимит 3); detector signals, `list_files` вне search_loop, zero-match search loop, range-aware `callKey`/blocking, productive read→search ABAB исключён |
| #26 | `fix/stage5-strategy-knowledge` | P4.3: failedAttempt+lesson на каждую стратегию, сохранение плана/TaskState/inspectedFiles, guard перечитывания после смены стратегии |
| #27 | `docs/s5-smoke-stop` | P5 STOP: первый smoke `small-01` FAIL (модель сама `git stash` откатила верный фикс; Stage 5 не вмешивался), вопрос и варианты |
| #28 | `docs/s5-smoke-resolved` | P5 RESOLVED: вариант A владельца, повторный полный smoke `s5-smoke-2` PASS 3/3 |
| #29 | `fix/stage5-reread-guard` | Фикс после итерации 2: guard только для полного чтения (ranged-диапазоны разрешены — исправлен регресс `hard-ext-01 c5`), `Not re-read` вместо повторного контента на unchanged cache hit |
| #30 | `docs/s5-iter3-stop` | Итерация 3 FAIL / STOP: ADR-016, `docs/questions/S5-STOP.md`, артефакты итераций 2–3 |

Non-merge commits: `b082e8e` (P1), `c4baa33` (P2), `ddc41e8` (P3),
`73e0450` (P4.1), `df38695` (P4.2), `7248e37` (P4.3), `2652adc` (P5 STOP),
`0c20bc0` (P5 resolved), `f7b0553` (P4.3-reread), `09fe48b` (iter3 STOP).
Merge commits: `e4fc5c4`, `a8cac79`, `a7792ef`, `b287833`, `c584f5f`,
`8bfbb2e`, `3d243a6`, `fd83844`, `69149c2`, `564d566`.

## 2. Изменённые файлы кода

- `src/benchmark/runner.ts` — fixed workspace/env passthrough/difficulty env.
- `src/benchmark/acceptance.ts` — noise band, observational category.
- `src/benchmark/metrics.ts` — TaskState/prompt `noProgressTokenShare`,
  window `falseInterventions`.
- `src/config.ts` — `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED`,
  `DEEPFORGE_TASK_DIFFICULTY`.
- `src/progress/controller.ts` — stalled-last-chance, gate/cooldown/cap,
  failedAttempt, range-aware callKey.
- `src/progress/loop-detection.ts` — signals, FP suppression, productive
  alternation.
- `src/runtime/agent.ts` — observe-only wiring, turn/currentSignals,
  strategy guard, Not re-read notice.
- `benchmarks/gates.json` — только P1 (ADR-014), после P1 не менялся.
- `docs/DECISIONS.md` — ADR-014, ADR-015, ADR-016; ADR-013 остался на месте.
- `scripts/benchmark.ts` — dotenv, `--controller`, fixed workspace cleanup.
- Тесты: обновлены/добавлены в `tests/benchmark.test.ts`,
  `tests/acceptance.test.ts`, `tests/controller.test.ts`,
  `tests/loop-detection.test.ts`, `tests/progress-tracker.test.ts`,
  `tests/helpers.ts`, `tests/file-cache.test.ts`, `tests/cache.test.ts`
  (итог: **299 тестов**).

## 3. Тестирование (L1/L2, mock, 0 токенов)

- Финальный гейт: `npm test` — **299/299 pass**; `npm run typecheck` зелёный;
  `npm run build` зелёный (логи в `logs/`).
- Новые/изменённые проверки Stage 5:
  - P1: fixed workspace ×3, build env child+checks, delta inside noise is
    not a FAIL, observe-only detects but does not intervene, ADR-014
    metrics/falseInterventions window, config env.
  - P4.1: `stalls only after strategy ladder exhausted`,
    `does not stall with pending plan steps and budget left`,
    `hard difficulty uses wider no-progress window`,
    `forces compaction and replan before stalling`.
  - P4.2: `no intervention when progress in window`,
    `no intervention on a turn with new file fact or test`,
    `respects cooldown`, `caps interventions per run`,
    `changed file re-read is not a loop`,
    `distinct ranges are not parameter drift`,
    `productive read-search alternation not flagged`.
  - P4.3: `records failed attempt with lesson`,
    `strategy change preserves plan and inspected files`,
    `blocks re-read of unchanged inspected file after strategy change`,
    `strategy change still allows reading a distinct range`.
- Накопительные L2-пробы: anchor 1–10 compaction (10/10),
  false-completion, kill-resume, policy, ruled-out — зелёные в полном прогоне
  299/299. В отдельном параллельном запуске process-тест
  `second process on the same session id...` дал транзиентный сбой, при
  одиночном перезапуске прошёл (лог `logs/.tmp-s5-final-probe-rerun.log`).

## 4. Live-прогоны, вердикты и токены

| Этап | Прогон | Результат | Токены |
|---|---|---|---:|
| P3 аблация (`--progress on --controller off`) | s5-ablate-b1/b2/b3 | success 6/9, 6/9, 7/9 (median 0.667); вывод: контроллер — главный вред, observe-only детектор безвреден | 7 378 501 |
| P5 smoke #1 | s5-smoke | hard-ext PASS 40 ходов, medium-02 PASS filesRead14 rep0, small-01 FAIL (самооткат `git stash`) | 1 076 399 |
| P5 smoke #2 (вариант A) | s5-smoke-2 | PASS 3/3: hard-ext 40 ходов, medium-02 filesRead16 rep0, small-01 completed, 0 интервенций | 1 222 124 |
| P6 итерация 2 baseline N=3 | s5-i2-b1/b2/b3 | success 6/9, 7/9, 7/9 (median 0.778) | 8 155 734 |
| P6 итерация 2 candidate N=5 | s5-i2-c1..c5 | success 7/9, 6/9, 5/9, 7/9, 6/9 (median 0.667) | 12 825 403 |
| P6 итерация 2 acceptance | `--stage 5` | **FAIL**: successRate 0.6667<0.7778, repeatedActionsHardReduction -0.2500; probes/wiring/veto/falseInterventions/observational PASS | — |
| P6 итерация 3 baseline N=3 | s5-i3-b1/b2/b3 | success 7/9, 7/9, 7/9 (median 0.778) | 8 340 119 |
| P6 итерация 3 candidate N=5 | s5-i3-c1..c5 | success 6/9, 5/9, 6/9, 7/9, 7/9 (median 0.667) | 12 422 336 |
| P6 итерация 3 acceptance | `--stage 5` | **FAIL**: successRate 0.6667<0.7778, repeatedActionsHardReduction -0.6000; probes/wiring(13 strategyChangeAfterLoop)/veto(0)/falseInterventions(1)/observational PASS | — |

Итог токенов: P1 0, P2 0, P3 7 378 501, P4 0, P5 2 298 523,
P6 i2 20 981 137, P6 i3 20 762 455 → **Stage 5 fix 51 420 616**;
историческая итерация 1 ≈9 103 847; всего Stage 5 ≈60 524 463 из 100M;
P7 — 0.

### Вердикты REPORT.md

- Итерация 1: `benchmarks/reviews/stage-5/REPORT.md` — FAIL.
- Итерация 2: `benchmarks/reviews/stage-5-i2/REPORT.md` — FAIL.
- Итерация 3 (последняя): `benchmarks/reviews/stage-5-i3/REPORT.md` — FAIL.
  Копии всех трёх и per-task medians — в `tests/reports/benchmarks/`.

### Почему FAIL системный (ADR-016)

- `repeatedActionsHardReduction >= 0.30 beyond noise`: в i3 baseline Hard
  repeatedActions `[4,11,5]`, медиана 5, noise 7 (относительный шум 1.4) →
  требуется `candidateMedian < -3.5` (невозможно для неотрицательного
  счётчика); в i2 `[11,12,13]` (медиана 12, noise 2) → `< 6.4`, где
  `hard-lumen-01` manual-gated не решается ни там, ни там, а
  `hard-resume-01` содержит легитимные post-kill re-read.
- `successRate >= 7/9`: `hard-lumen-01` и `medium-03` не решаются в baseline
  (максимум candidate 7/9); флапинг малых задач и `hard-ext-01` — не-Stage-5
  (cmd.exe vs PowerShell в описании, pre-existing красные тесты фикстур,
  `git stash` в smoke), при veto=0 и falseInterventions=1.
- Механизм wired: P4 устранил преждевременный `stalled`, thrashing
  `medium-02`, снизил повторы `hard-lumen` 6–11 → 1–2, falseInterventions 1,
  wiring 13; но пороги/шум не менялись post-hoc.

## 5. Артефакты и логи в этом пакете

- `tests/reports/benchmarks/` — копии `REPORT.md` (итерации 1–3),
  `diagnosis.md`, `probes.json`, smoke/ablation отчёты, per-run report.md/json
  baseline/candidate итераций 2–3, `lumen-known-red.txt`.
- `tests/reports/docs/` — снимки `DECISIONS.md` (ADR-014/015/016),
  `IMPLEMENTATION_STATUS.md`, `TEST_COVERAGE_MAP.md`, `S5-REVIEW.md`,
  `S5-smoke.md`, `S5-STOP.md`.
- `tests/reports/logs/` — все логи сегодняшних команд (тесты, typecheck,
  build, P3 аблация, P5 smoke, P6 baseline/candidate/acceptance, диагностика,
  финальные probes).
- `tests/reports/scripts/` — Python-скрипты офлайн-диагностики/архивации.
- Полные сырые артефакты (traces/transcripts/patches/events/JSON) лежат в
  `benchmarks/reviews/stage-5{,-i2,-i3}/` и
  `benchmarks/baselines/stage5-fix-i{2,3}/` (закоммичены PR #23/#30).

## 6. Перепроверка (recheck)

- `benchmarks/gates.json` после P1 (коммит `b082e8e`) не менялся:
  `git log b082e8e..HEAD -- benchmarks/gates.json` пуст; task JSON и промпты
  не менялись; вердикт итерации 1 не отменялся.
- Код заморожен после PR #29 (`69149c2`) на все P6-прогоны:
  `git diff --stat 69149c2..HEAD -- src benchmarks/tasks scripts` пуст.
- Изменения `src` за весь Stage 5 fix — только разрешённые P1/P4 файлы.
- Секрет-скан всех артефактов/логов/отчётов (`sk-[A-Za-z0-9]{20,}` и
  значение `DEEPSEEK_API_KEY`) — 0 совпадений.
- `npm test` 299/299, typecheck/build зелёные (финальный прогон после
  добавления этого пакета — см. `logs/.tmp-final-gate-*.log`).
- `git status` чистый (кроме внешних untracked harness-файлов `.claude*`).

## 7. Блокеры и следующий шаг

`docs/questions/S5-STOP.md` (OPEN): варианты владельца —
A) пересмотр подхода/гейтов Stage 5 через новый ADR до прогонов;
B) отдельная задача на не-Stage-5 флапинг (shell/фикстуры);
C) зафиксировать Stage 5 BLOCKED/частично принятым по L2.
До решения владельца новые live-прогоны не запускать.

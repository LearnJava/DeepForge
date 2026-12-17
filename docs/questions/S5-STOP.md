# Вопрос / блокер — Stage 5 fix STOP после 3-й итерации FAIL

**Статус: OPEN — STOP по стоп-правилу (3 итерации без PASS). P7 не запускался.
Этап 5 по L3 не принят.**

## Факты

- Итерация 1 (исходный S5-REVIEW, `benchmarks/reviews/stage-5/REPORT.md`):
  **FAIL** — `repeatedActionsHardReduction -1.1905`, `noProgressTokenShareDelta
  +0.0093`, `successRate 0.5556`, `falseInterventions 16`, veto
  `hard-ext-01`/`medium-02`.
- Итерация 2 (`benchmarks/reviews/stage-5-i2/REPORT.md`): **FAIL** —
  `successRate 0.6667 < 0.7778`, `repeatedActionsHardReduction -0.2500`;
  probes/wiring/veto/falseInterventions/observational PASS.
- Итерация 3 (`benchmarks/reviews/stage-5-i3/REPORT.md`): **FAIL** —
  `successRate 0.6667 < 0.7778`, `repeatedActionsHardReduction -0.6000`;
  probes/wiring (13 `strategyChangeAfterLoop`)/veto/falseInterventions(1)/
  observational PASS.
- Обе итерации 2–3 шли после фиксов P1–P4 (PR #21–#26) и фикса P4.3-reread
  (PR #29): `npm test` 299/299, typecheck/build зелёные; `gates.json`,
  task JSON и промпты не менялись после fix-итераций.
- Расход: P3 7 378 501 + P5 2 298 523 + P6 i2 20 981 137 + P6 i3 20 762 455
  = **51 420 616** токенов (плюс историческая итерация 1 ≈9.10M; всего
  ≈60.5M из 100M). P1/P2/P4 — 0 токенов.

## Системная причина FAIL (не缺陷 конкретного фикса)

1. **`repeatedActionsHardReduction >= 0.30 beyond noise` математически
   недостижим при малом целом baseline.** В итерации 3 baseline Hard
   repeatedActions по прогонам: `[4, 11, 5]`, медиана `5`, `noise = 7`
   (`max−min`), относительный шум `7/5 = 1.4`. Требование
   `reduction > 0.30 + 1.4 = 1.7` означает `candidateMedian < 5 · (1−1.7) =
   −3.5` — отрицательное число повторов невозможно. В итерации 2:
   baseline `[11, 12, 13]`, медиана 12, noise 2 → нужно
   `candidateMedian < 6.4`, при этом `hard-lumen-01` (manual-gated, не
   решается ни в baseline, ни в candidate) и `hard-resume-01` (легитимные
   post-kill re-read, считаются `repeatedActions`) дают шум/пол, сравнимый с
   эффектом. `hard-lumen-01` повторные чтения удалось снизить (6–11 → 1–2
   благодаря `Not re-read`), но медиана Hard-повторов всё равно осталась
   выше baseline из-за `hard-resume-01` (4→6 в i3) и низкого baseline-шума.
2. **`successRate >= baseline` (7/9) упирается в не-Stage-5 флапинг.**
   `hard-lumen-01` и `medium-03` не решаются в baseline (0/3), максимум
   candidate — 7/9. Провалы `small-01/02/03` и `hard-ext-01` в кандидатах
   вызваны поведением модели/окружения (`cmd.exe` вместо заявленного в
   описании `run_command` PowerShell, PowerShell-синтаксис в командах,
   pre-existing красные тесты фикстуры, `git stash` собственного фикса в
   smoke), а не интервенциями Stage 5 (в этих прогонах интервенций 0 или
   1–2, veto=0, `falseInterventions=1`). В итерации 3 baseline дал 7/9
   трижды, candidate — 6/9,5/9,6/9,7/9,7/9 (медиана 6/9).
3. **Wiring/falseInterventions/probes после P4 в норме:** probes PASS,
   `strategyChangeAfterLoop` 5 (i2) и 13 (i3), `falseInterventions 1 <= 2`,
   veto 0, `noProgressTokenShare` observational в шумовой полосе. То есть
   механизм wired и не даёт ложных интервенций, но цели/guard'ы упираются в
   шум и не-Stage-5 флапинг.

## Варианты решения владельца (требуется до любых новых live-прогонов)

- **A. Пересмотреть подход/гейты Stage 5 через новый ADR (до прогонов):**
  например, переопределить `repeatedActionsHardReduction` на метрику без
  шума от нерешённых задач (только решённые/或不含 manual-gated, или
  relative per-task), ввести floor шумовой полосы/агрегацию по N, и
  зафиксировать `successRate` с учётом не-Stage-5 флапинга. Требует явного
  решения владельца, так как меняет пре-регистрированные пороги.
- **B. Сначала отдельной задачей убрать не-Stage-5 флапинг** (согласовать
  shell `run_command` с описанием/промптами на Windows, либо
  изолировать small-задачи от pre-existing красных тестов), затем новая
  итерация Stage 5 Review. Это вне scope Stage 5 fix.
- **C. Принять Stage 5 как BLOCKED/частично принятый по L2** (probes,
  wiring, veto, falseInterventions зелёные; L3 target/guard не доказаны из-за
  шума/флапинга) и не тратить оставшийся бюджет на повторные прогоны.

## Что уже проверено

- Все PR и артефакты итераций 2–3 сохранены:
  `benchmarks/reviews/stage-5-i2/`, `benchmarks/reviews/stage-5-i3/`,
  `benchmarks/baselines/stage5-fix-i2/`, `benchmarks/baselines/stage5-fix-i3/`.
- `benchmarks/gates.json` после P1 (PR #21) не менялся; task JSON/промпты не
  менялись; вердикт итерации 1 не отменялся.
- P6 выполнялся в одном окне, `hard-lumen-01` первым в каждом прогоне,
  модель `deepseek-flash`, без моков; `npm test` 299/299.

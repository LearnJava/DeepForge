# Вопрос / блокер — P5 smoke (Stage 5 fix, итерация 2)

**Статус: RESOLVED (вариант A) — выполнен один повторный полный smoke s5-smoke-2: PASS 3/3. P6 разрешён.**

## Resolution (2026-12-17)

Владелец выбрал вариант A. Повторный полный smoke (--tasks hard-ext-01,medium-02,small-01 --tag s5-smoke-2):
- hard-ext-01 PASS, 40 ходов, 959 030 токенов;
- medium-02 PASS, filesRead 16, repeatedActions 0, 179 289 токенов;
- small-01 completed success, 12 ходов, 0 интервенций, 83 805 токенов.
Итого P5: 1 076 399 + 1 222 124 = 2 298 523 токенов (лимит 3M).
Артефакты: enchmarks/reviews/stage-5/smoke-2/ и .tmp-s5-smoke-2.log.


## Что требует пункт

P5 smoke (хендофф Stage 5 fix):

```
npm run benchmark -- --tasks hard-ext-01,medium-02,small-01 --tag s5-smoke
```

Ожидания:
- `hard-ext-01` доходит до ≥30 ходов и **решается**;
- `medium-02` filesRead ≤20, repeatedActions ≤5;
- `small-01` решена, интервенций ≤1.

Стоп-правило: «Провал → STOP, назад к P2/P4, полный ревью не запускать.»

## Факт прогона (2026-12-17, `s5-smoke`)

Команда выполнена ровно один раз, артефакты сохранены в
`benchmarks/reviews/stage-5/smoke/` (`s5-smoke-2026-12-17.json/.md`,
`small-01.trace.jsonl`, `small-01.transcript.jsonl`), лог — `.tmp-s5-smoke.log`.

| task | status | success | steps | tokens in+out | filesRead | repeatedActions | falseInterventions |
|---|---|---:|---:|---:|---:|---:|---:|
| hard-ext-01 | max_turns_reached | **true** (proof ok) | 40 | 865 758 | 8 | 1 | 0 |
| medium-02 | max_turns_reached | **true** (proof ok) | 20 | 146 698 | 14 | 0 | 0 |
| small-01 | max_turns_reached | **false** (proof fail) | 12 | 63 943 | 5 | 0 | 0 |

Итого токенов P5: **1 076 399** (лимит 3M — не превышен).

- `hard-ext-01`: требование ≥30 ходов и решена — выполнено (40 ходов, PASS).
- `medium-02`: filesRead 14 ≤20, repeatedActions 0 ≤5 — выполнено.
- `small-01`: **не решена** (range-tests exit 1, `src/range.ts` не содержит
  `<=`), интервенций 0 ≤1. Это единственный провал smoke-ожиданий.

## Почему `small-01` не решена (из транскрипта)

`benchmarks/reviews/stage-5/smoke/small-01.transcript.jsonl`:

1. turn 0–8: модель читает `src/range.ts`, `tests/range.test.ts`,
   `package.json`, `src/index.ts`, запускает shell-команды (часть падает из-за
   PowerShell-синтаксиса в `cmd.exe` и pre-existing красных тестов фикстуры).
2. turn 8: `apply_patch` корректно меняет
   `for (let i = start; i < end; i++)` → `for (let i = start; i <= end; i++)`.
3. turn 9: `tsx --test tests/range.test.ts` — **3/3 pass**.
4. turn 10–11: модель проверяет полный набор тестов и typecheck (там
   pre-existing красные `immutable`/`index`/`parse`/`round`), затем на turn 11
   выполняет
   `git status --short & ... & git stash & ... & node_modules\.bin\tsx --test tests\ > baseline.txt ...`
   — **`git stash` откатывает собственный применённый патч `src/range.ts`**.
5. turn 11 — последний ход (`maxTurns=12` для difficulty small); на post-check
   `src/range.ts` снова в исходном состоянии → proof FAIL.

Trace `small-01.trace.jsonl`: 3 события `loop.detected` (`semantic`,
`run_command`), все **без `controllerStrategy`/`nextAction`** (гейт P4.2
подавил интервенции, т.к. прогресс в окне); `progress.stalled` нет. То есть
P4-контроллер на этом прогоне не вмешивался и ничего не сбрасывал; это
недетерминированное поведение модели (самооткат `git stash`), а не
срабатывание Stage 5.

## Наблюдения для P6 (риск wiring, не часть критериев smoke)

В smoke-трейсах 0 интервенций с `controllerStrategy`:
- `hard-ext-01`: 7 `loop.detected`, 0 с `controllerStrategy`, 5
  `progress.stalled` без стратегии (гейт P4.2 требует пустое окно прогресса
  и cooldown/лимит);
- `medium-02`: 0 `loop.detected`, 2 `progress.stalled` без стратегии;
- `small-01`: 3 `loop.detected`, 0 с `controllerStrategy`.
Wiring-гейт P6 (`loop.detected` с `controllerStrategy` + последующий другой
`tool.called`) на smoke-наборе был бы красным; в полном прогоне P6 есть
9 задач × N=5, но риск сохраняется.

## Варианты

- **A. Разрешить один повторный полный smoke (3 задачи, новый тег, ~1M
  токенов), без выборочного повтора `small-01`.** Проверит, является ли
  провал `small-01` разовой стохастикой; при повторе только одной `small-01`
  — это было бы выборочным повтором «до лучшего» (запрещено). После A, если
  снова провал — STOP/эскалация.
- **B. Принять smoke как есть и перейти к P6.** Обоснование: `hard-ext-01` и
  `medium-02` прошли, `small-01` упал из-за самоотката модели `git stash`,
  Stage 5-механизм не вмешивался (0 интервенций). Риск: P6 стартует с
  известным недетерминированным провалом `small-01`; свежий baseline N=3 и
  candidate N=5 могут дать veto/снижение successRate. Дополнительно риск
  wiring-гейта (см. выше).
- **C. Остановить Stage 5 fix как FAIL по P5.** Не запускать P6; зафиксировать
  итерацию 2 как не прошедшую smoke; оценить остаток бюджета/итераций.

## Что уже проверено

- P4.1/P4.2/P4.3 смержены (PR #24–#26), `npm test` 298/298, typecheck/build
  зелёные, накопительные L2-пробы S3/S4 зелёные.
- P5 выполнен один раз, 1 076 399 токенов, артефакты сохранены.
- Пороги `benchmarks/gates.json`, task JSON и `prompt`'ы не менялись.

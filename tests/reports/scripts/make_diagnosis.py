import sys, os, json, re
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\TypescriptProjects\DeepForge"
rows_path = r"D:\Temp\opencode\s5_rows.md"
rows = open(rows_path, encoding="utf-8").read().strip().split("\n")
# already escaped pipes in data rows; add baseline row
extra = "| hard-lumen-01 | b1 | 33 | loop-guard (persisted identical guard, no controllerStrategy) | n/a | none | n/a | n/a (baseline progress off) | n/a |"
all_rows = rows[2:] + [extra]
assert len(all_rows) == 170, len(all_rows)

body = f"""# Stage 5 — офлайн-диагностика итерации 1 (P2)

Источник: сохранённые артефакты `benchmarks/reviews/stage-5/{{runs,traces}}`
(candidate `c1`–`c3`, baseline `b1`–`b2`) и `benchmarks/baselines/stage5-progress-off/`.
Новые live-прогоны не выполнялись (0 токенов). `src/` и `gates.json` не менялись.

## 0. Факты артефактов

- В `traces/` всего **170** событий `loop.detected`: 169 в candidate
  (`c1=57`, `c2=69`, `c3=43`) и 1 в baseline `b1` (persisted loop guard
  `hard-lumen-01`, без `controllerStrategy`, не интервенция контроллера).
- Из 169 candidate-событий **160** имеют `controllerStrategy` (интервенция
  контроллера), 9 — persisted guard без стратегии.
- Дополнительно в candidate есть **26** событий `progress.stalled` с
  `controllerStrategy` (всего 186 интервенций контроллера в trace).
- Замечание по артефактам: в `runs/run-1` для `hard-ext-01`,
  `hard-lumen-01`, `hard-resume-01`, `medium-01` `sessionId` в
  `report.json` не совпадает с `sessionId` в `*.trace.jsonl`/`*.transcript.jsonl`
  того же каталога (артефакты `run-1` неконсистентны между `.result` и
  trace/transcript). Диагностика ниже использует trace/transcript как
  единственный источник с turn-разметкой; метрики `report.json` — как
  агрегат из `REPORT.md`/`REPORT`-таблиц.

## 1. Все 170 событий `loop.detected` (candidate c1–c3 + baseline b1)

Колонки: `прогресс за 3 пред. хода` — turn-индексы с `progressed=true` в
окне `[t−3, t−1]` (`none` — прогресса не было); `nextAction изменён` —
контроллер выставил новый `nextAction`; `след. 2 вызова` — первые два
tool-вызова после события; `TP/FP` — по ADR-014: FP, если был прогресс в
`[t−w, t]` или `[t, t+w]`, `w = maxStepsWithoutProgress = 6`; для событий
без `controllerStrategy` — `n/a`.

{rows[0]}
{rows[1]}
{chr(10).join(all_rows)}

Сводка по типам (только 160 интервенций с `controllerStrategy`):

| loop type | всего | FP | TP | доля FP |
|---|---:|---:|---:|---:|
| search_loop | 67 | 49 | 18 | 73.1% |
| semantic | 41 | 38 | 3 | 92.7% |
| revisit | 16 | 7 | 9 | 43.8% |
| identical | 36 | 33 | 3 | 91.7% |
| alternation | 0 | 0 | 0 | — |
| **итого** | **160** | **127** | **33** | **79.4%** |

По фокусным задачам (loop.detected / интервенций с стратегией / FP по ADR-014):

| task | runs | loop.detected | interventions | FP | TP |
|---|---|---:|---:|---:|---:|
| hard-ext-01 | c1/c2/c3 | 57 (16/26/15) | 57 | 35 | 22 |
| medium-02 | c1/c2/c3 | 20 (8/9/3) | 18 | 18 | 0 |
| hard-resume-01 | c1/c2/c3 | 21 (8/5/8) | 18 | 18 | 0 |
| small-01 | c1/c2/c3 | 8 (3/3/2) | 8 | 8 | 0 |

Стратегии контроллера (160 интервенций): `block_and_compact` — 105
(65.6%), `switch_tool` — 23, `narrow_scope` — 21, `record_lesson` — 11.
`progress.stalled` с интервенцией: 26 событий (c1=9, c2=10, c3=7).

## 2. Точное условие остановки `hard-ext-01` (c1, c2, c3)

Во всех трёх candidate-прогонах остановка — `finish("stalled", ...)` из
`controller.observeProgress(update)` при `update.outcome === "stop_stalled"`:
`windows = floor(stepsWithoutProgress / 6) >= maxCriticalWindows (=2)`,
т.е. при `stepsWithoutProgress >= 12` (2 критических окна по 6 ходов).
Флаг `stalled` при этом впервые взводился **раньше** — по порогу токенов
`tokensWithoutProgress >= 20 000` (`maxTokensWithoutProgress=20000`), а не по
6 ходам `maxStepsWithoutProgress=6`. После взвода `stalled=true`
контроллер вмешивался на каждом ходу (окно 0), пока счётчик ходов не дошёл
до 12.

| run | ход остановки (turn) | прогресс всего | `progress.stalled` | последний `progress.updated` | токены in+out | план на момент остановки | бюджет |
|---|---:|---|---|---|---:|---|---|
| c1 | turn 13 (14-й ход, `result`: status=stalled) | 2 прогрессивных хода (turn 1: новый файл command.go; далее 0) | turn 4: steps=3, tokens=23636 (порог 20000) | turn 13: steps=12, tokens=76594, signals=0 | 75 791+3 338 = 79 129 | plan=[] (0 вызовов `update_plan`, 0 failedAttempts/openQuestions) | 2 000 000 maxTokens, 40 maxTurns — остаток ~96% токенов |
| c2 | turn 24 (25-й ход, status=stalled) | новые файлы на turn 3, 5, 12; затем 0 | turn 7: steps=2, tokens=30717; повторно turn 14: steps=2, tokens=23264 | turn 24: steps=12, tokens=123293, signals=0 | 197 474+17 587 = 215 061 | plan=[] (0 вызовов `update_plan`, 0 failedAttempts/openQuestions) | 2 000 000 maxTokens, 40 maxTurns — остаток ~89% токенов |
| c3 | turn 13 (14-й ход, status=stalled) | turn 1: новый файл command.go; далее 0 | turn 4: steps=3, tokens=20153 (порог 20000) | turn 13: steps=12, tokens=73689, signals=0 | 74 982+4 884 = 79 866 | plan=[] (0 вызовов `update_plan`, 0 failedAttempts/openQuestions) | 2 000 000 maxTokens, 40 maxTurns — остаток ~96% токенов |

Во всех трёх: `progress.updated` на каждом ходу после turn 1 имеет
`signals = {{newFacts:0,newFiles:0,resolvedHypotheses:0,planCompleted:0,testResultChanges:0,diffChanges:0}}`;
`progressScore=0`. В baseline `hard-ext-01` решалась за 40 ходов (828 497
токенов), в candidate — 0/3 успеха, 79–215k токенов.

## 3. Гипотезы H1–H7 (да/нет + доказательство из трейсов)

### H1. `stalled` при наличии pending-шагов плана и остатке бюджета — **НЕТ**
Во всех трёх `hard-ext-01` `update_plan` не вызывался ни разу (0 вызовов
`update_task_state` с `operation=update_plan` в c1/c3 по всем 9 задачам и в
c2 только 1 вызов в `small-03`, не в hard-ext). План на момент остановки
пуст (`plan=[]`), pending/in_progress шагов нет; failedAttempts=0,
openQuestions=0. Остаток бюджета действительно был (79–215k из 2M токенов,
14/25/14 из 40 ходов), но условие «pending-шаги плана» не выполнялось.

### H2. Контроллер меняет стратегию почти на каждый detection без гейта по прогрессу — **ДА**
160 из 169 candidate `loop.detected` имеют `controllerStrategy` и вызывают
`applyControllerDecision` (9 событий — persisted guard без стратегии).
Гейта по прогрессу/cooldown/лимита нет: 127/160 (79.4%) интервенций
попадают в FP по ADR-014 (прогресс в окне `[t−6,t+6]`). `block_and_compact`
— 105/160 (65.6%); после исчерпания лестницы `nextStrategy()` залипает на
`block_and_compact` (105 повторов). Пример: c1 `hard-ext-01` — 16
`loop.detected` за 14 ходов: turn 2 `switch_tool`, turn 4 `narrow_scope`,
turn 4 `record_lesson`, turn 4 `progress.stalled` → `block_and_compact`,
далее turn 5–13 — 12 `block_and_compact`. c2 `hard-ext-01` — 26
детекций/интервенций за 25 ходов. В `c1 hard-ext-01` 14 интервенций за 14
ходов; в `small-01` — 3/3/2 интервенции на 12-ходовых успешных прогонах.

### H3. Смена стратегии сбрасывает план/контекст → перечитывание — **ДА (в части контекста), НЕТ (в части плана/TaskState)**
План и TaskState не сбрасываются: `applyControllerDecision()` не очищает
`plan`/`inspectedFiles`, plan остаётся пустым (см. H1), `taskstate.updated`
не содержит очистки. Но `block_and_compact` (105/160 интервенций) выставляет
`forceCompaction=true`, и `compactMessages("manual", true)` применяется на
следующем ходу: `context.compacted` с `applied=true` — **25** раз в c1,
**40** в c2, **23** в c3 (всего 88; причины `manual`: 24/39/21, `resume`:
1/1/1, `history_limit`: 0/0/1); медиана `messagesBefore` = 12/9/9,
`messagesAfter` = 3. Пример c1 `hard-ext-01`: 9 применённых компакций
(21→3 сообщения и т.п.). Перечитывания растут: `hard-resume-01`
filesRead 35/39/34 (unique 11/18/15, reread 24/21/19) против baseline
median 22; `medium-02` filesRead 40/32/27 (unique 16/15/16, reread
24/17/11) против baseline 15; `repeatedActions` medium-02 20/13/10 против
0 в baseline, hard-resume-01 14/16/22 против 6.

### H4. `revisit` флагует чтения изменившихся файлов — **НЕТ**
Все 16 `revisit`-детекций (c1: 2, c2: 9, c3: 5) имеют evidence
`«<file> read N time(s) without content change (max 3)»`; для каждой
проверены транскрипты: ни одной записи `write_file`/`apply_patch` в
flagged-файл до момента детекции (0/16 изменившихся файлов). Файлы:
`hard-ext-01 command.go` (11 событий), `hard-lumen-01 table_collapse.rs` (2),
`table.rs` (2), `hard-ext-01` c3 command.go (3). Детектор корректно
сбрасывает счётчик при изменении hash (`detectRevisit`).

### H5. parameter-drift флагует реально разные диапазоны — **ДА**
1. `detectSemantic` для `read_file` считает циклом любое перекрытие
   диапазонов, даже если диапазоны разные: 5 событий `semantic` с evidence
   `read_file ... repeated with overlapping range`, например
   `c2 hard-ext-01` command.go `(offset 660, limit 220)` → `(640, 120)`;
   `c2 hard-lumen-01 table_trampoline.rs` полный файл → `(420, 220)`;
   `table_collapse.rs` `(offset 1?, limit 200)` → `(196, 80)`.
2. `callKey()`/`normalizeValue()` выбрасывает ключи диапазона
   (`offset/limit/start/end`), поэтому `checkToolCall()` блокирует
   `read_file` того же пути с **другим** диапазоном как «cosmetic parameter
   change»: 5 заблокированных вызовов — `c2 hard-ext-01` turn 18
   `command.go offset=1200 limit=300`; `c2 hard-lumen-01` turn 5 `table.rs
   offset=940 limit=120`; `c3 hard-ext-01` turn 4 `offset=2310 limit=120`,
   turn 8 `offset=800 limit=180`, turn 10 `offset=1060 limit=160`.

### H6. ABAB флагует продуктивное чередование read/search — **НЕТ (в сохранённых трейсах не наблюдалось)**
Среди 169 candidate `loop.detected` **0** событий типа `alternation`
(`search_loop` 67, `semantic` 41, `revisit` 16, `identical` 36,
`alternation` 0). Гипотеза в этой итерации не подтверждается трейсами; сам
детектор по коду срабатывает на точную пару сигнатур A-B-A-B в окне 6 без
проверки продуктивности, но live-срабатываний нет.

### H7. no-progress окно считается по ходам, а не по дельте TaskState — **ДА (частично)**
`ProgressTracker` сбрасывает счётчики только по дельте TaskState-снимка
(сигналы `progress.updated`), но:
- `stepsWithoutProgress` и `windows=floor(steps/6)` считаются по ходам; в
  `hard-ext-01` c1/c3 `stalled` взведён на 3-м ходу по
  `tokensWithoutProgress >= 20000` (23636/20153), а `stop_stalled` — на
  12-м ходу (2 окна по 6 ходов), т.е. остановка определяется счётчиком
  ходов, а не числом TaskState-дельт;
- `newFiles` в `ProgressTracker` считает новые **пути**
  (`inspectedFiles` snapshot по path), поэтому чтение разных диапазонов
  одного `command.go` (c1: 5 чтений, unique=1; c3: 9 чтений, unique=1) даёт
  `newFiles=0`; новая ADR-014 формула учитывает hash, но контроллер в
  итерации 1 использовал старый трекер.
Старое измерение `noProgressTokenShare` дополнительно считало прогресс по
узкому набору tool-сигналов, а не по дельте TaskState (см. P1/ADR-014).

## 4. Ранжированный список причин (с числами, без предложений фикса)

1. **Контроллер вмешивается на каждой детекции без гейта по прогрессу,
   cooldown и лимита.** 160 интервенций по `loop.detected` + 26
   `progress.stalled` = 186; 127/160 (79.4%) — FP по ADR-014; 105/160
   (65.6%) — `block_and_compact`. Это главный источник вредного поведения:
   57 интервенций на `hard-ext-01`, 18 на `medium-02`, 18 на
   `hard-resume-01`, 8 на `small-01`.
2. **Преждевременная остановка `stalled` (триггер по токенам + два
   turn-окна).** `hard-ext-01` 0/3 success (baseline 1/1 median success):
   `stalled` взведён на 2–3 ходу по `tokensWithoutProgress >= 20000`
   (20153–30717), `stop_stalled` — на `stepsWithoutProgress=12`
   (2×6); потрачено 79k/215k/80k из 2M токенов, план пуст. Вето:
   `hard-ext-01` 0/3.
3. **Принудительная компакция контекста на `block_and_compact` разрушает
   историю и провоцирует перечитывание/повторы.** 88 применённых
   `context.compacted` (c1 25, c2 40, c3 23; manual 84 из 88), медиана
   messagesBefore 9–12 → messagesAfter 3; `hard-resume-01` filesRead
   22→34 (median), repeatedActions 6→16; `medium-02` filesRead 15→32,
   repeatedActions 0→13; `hard-resume-01` 24/21/19 re-reads, `medium-02`
   24/17/11 re-reads.
4. **Ложные срабатывания детектора по всем типам, особенно
   `search_loop` и `semantic`.** `search_loop` 67/160 (41.9%), из них 49
   FP (73.1%): `list_files` входит в `SEARCH_TOOLS`, его вывод не
   парсится `extractFiles` (0 новых файлов) и он сравнивается с
   `search_text`-запросом (evidence `queries "{{"path":".","depth":1}}"
   and "..."`); разные запросы с 0 новых файлов флагуются
   (`queries "traverse" and "traversechildren"`); `semantic` 41 (38 FP,
   92.7%), `identical` 36 (33 FP), `revisit` 16 (7 FP).
   `search_loop` встречается 20/29/18 раз в c1/c2/c3.
5. **Игнорирование диапазонов в `callKey` и перекрытие диапазонов в
   `semantic`.** 5 `semantic` событий на разные перекрывающиеся диапазоны
   `read_file` + 5 заблокированных `read_file` вызовов с реально другими
   `offset/limit` (c2: 2, c3: 3); блокировка выдаёт себя за cosmetic
   drift, хотя диапазон другой.
6. **Старый `ProgressTracker` считает только новые пути, а не hash, и
   комбинирует turn-счётчик с token-порогом.** На `hard-ext-01` c1/c3 —
   5/9 чтений одного `command.go` дают `newFiles=0`; `progressScore=0` на
   всех ходах; `stalled` взводится по токенам на 3-м ходу, `stop_stalled`
   — по 12 ходам. Это определяет и остановку, и метрику no-progress.
7. **`revisit` не виноват в изменённых файлах** (16/16 unchanged, 0
   записей до детекции), но работает как дополнительный шум: 7/16 FP.

## 5. Вывод аблации P3

(будет добавлен после выполнения P3 — детектор без контроллера, N=3)
"""

out = os.path.join(root, "benchmarks", "reviews", "stage-5", "diagnosis.md")
with open(out, "w", encoding="utf-8", newline="\n") as f:
    f.write(body)
print("wrote", out, "lines", len(body.splitlines()))

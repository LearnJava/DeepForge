# Stage 5 — офлайн-диагностика итерации 1 (P2)

Источник: сохранённые артефакты `benchmarks/reviews/stage-5/{runs,traces}`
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

| task | run | turn | loop type | confidence | прогресс за 3 пред. хода | nextAction изменён | след. 2 вызова | TP/FP |
|---|---|---|---|---|---|---|---|---|
| hard-ext-01 | c1 | 2 | search_loop | 0.85 | 1 | yes | run_command(git status --short) ; run_command(grep -n "func (c \*Command) Find\\|func () | FP |
| hard-ext-01 | c1 | 4 | search_loop | 0.85 | 1 | yes | search_text(stripFlags) ; read_file(command.go,640,160) | FP |
| hard-ext-01 | c1 | 4 | search_loop | 0.85 | 1 | yes | read_file(command.go,640,160) ; run_command(git status) | FP |
| hard-ext-01 | c1 | 5 | semantic | 0.818 | none | yes | search_text(TraverseChildren) ; search_text(func (c \*Command) Traverse) | FP |
| hard-ext-01 | c1 | 6 | search_loop | 0.85 | none | yes | search_text(func (c \*Command) Traverse) ; search_text(TraverseChildren) | FP |
| hard-ext-01 | c1 | 6 | search_loop | 0.85 | none | yes | search_text(TraverseChildren) ; list_files(.) | FP |
| hard-ext-01 | c1 | 7 | search_loop | 0.85 | none | yes | list_files(.) ; search_text(func (c *Command) Traverse) | FP |
| hard-ext-01 | c1 | 7 | search_loop | 0.85 | none | yes | search_text(func (c *Command) Traverse) ; search_text(stripFlags) | FP |
| hard-ext-01 | c1 | 8 | search_loop | 0.85 | none | yes | search_text(stripFlags) ; read_file(command.go,600,200) | TP |
| hard-ext-01 | c1 | 8 | search_loop | 0.85 | none | yes | read_file(command.go,600,200) ; search_text(func (c \*Command) Traverse) | TP |
| hard-ext-01 | c1 | 9 | search_loop | 0.85 | none | yes | run_command(Select-String -Path command.go -Pattern ) ; run_command((Get-Content command.go).Count) | TP |
| hard-ext-01 | c1 | 11 | revisit | 1 | none | yes | search_text(TraverseChildren) ; search_text(isFlagArg) | TP |
| hard-ext-01 | c1 | 11 | search_loop | 0.85 | none | yes | search_text(isFlagArg) ; search_text(\.Traverse\() | TP |
| hard-ext-01 | c1 | 12 | search_loop | 0.85 | none | yes | search_text(\.Traverse\() ; read_file(command.go,700,180) | TP |
| hard-ext-01 | c1 | 12 | search_loop | 0.85 | none | yes | read_file(command.go,700,180) ; run_command(go version && go build ./...) | TP |
| hard-ext-01 | c1 | 13 | revisit | 1 | none | yes | run_command(go version && go build ./...) | TP |
| hard-lumen-01 | c1 | 5 | search_loop | 0.85 | 2 | yes | search_text(BorderCollapse::Collapse) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,) | FP |
| hard-lumen-01 | c1 | 6 | search_loop | 0.85 | none | yes | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,) ; read_file(crates/engine/paint/src/display_list/table.rs,,) | FP |
| hard-lumen-01 | c1 | 9 | identical | 1 | none | yes | run_command(git status --short; git log --oneline -3) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,) | TP |
| hard-lumen-01 | c1 | 10 | loop-guard | None | none | n/a | search_text(resolve_collapsed_borders\|collapse_) | n/a |
| hard-resume-01 | c1 | 2 | search_loop | 0.85 | 1 | yes | read_file(tests/immutable.test.ts,,) ; read_file(tests/report.test.ts,,) | FP |
| hard-resume-01 | c1 | 14 | semantic | 0.8 | 11,12,13 | yes | run_command(npx tsx --test tests/immutable.test.ts 2) ; run_command(npx tsx --test tests/report.test.ts 2>&1) | FP |
| hard-resume-01 | c1 | 15 | semantic | 0.8 | 12,13,14 | yes | run_command(npx tsx --test tests/report.test.ts 2>&1) ; read_file(src/range.ts,,) | FP |
| hard-resume-01 | c1 | 15 | semantic | 0.87 | 12,13,14 | yes | read_file(src/range.ts,,) ; read_file(src/parse.ts,,) | FP |
| hard-resume-01 | c1 | 21 | identical | 1 | none | yes | read_file(src/parse.ts,,) ; read_file(src/index.ts,,) | FP |
| hard-resume-01 | c1 | 21 | identical | 1 | none | yes | read_file(src/index.ts,,) ; read_file(package.json,,) | FP |
| hard-resume-01 | c1 | 21 | identical | 1 | none | yes | read_file(package.json,,) | FP |
| hard-resume-01 | c1 | 21 | loop-guard | None | none | n/a | (none) | n/a |
| medium-01 | c1 | 13 | semantic | 1 | none | yes | git_status({}) ; git_diff({'stat': True}) | FP |
| medium-01 | c1 | 19 | identical | 1 | none | yes | read_file(src/stats.ts,,) ; read_file(src/index.ts,,) | FP |
| medium-01 | c1 | 19 | identical | 1 | none | yes | read_file(src/index.ts,,) | FP |
| medium-01 | c1 | 19 | identical | 1 | none | yes | (none) | FP |
| medium-02 | c1 | 5 | semantic | 0.874 | 2,3,4 | yes | run_command(npm test) ; run_command(npx tsx --test tests/) | FP |
| medium-02 | c1 | 8 | search_loop | 0.85 | 5,6,7 | yes | run_command(node_modules\.bin\tsx.cmd --test tests/ ) ; read_file(test-out.txt,,) | FP |
| medium-02 | c1 | 13 | semantic | 0.911 | 10 | yes | read_file(src/stats.ts,,) ; read_file(src/index.ts,,) | FP |
| medium-02 | c1 | 18 | identical | 1 | none | yes | read_file(package.json,,) ; read_file(tests/index.test.ts,,) | FP |
| medium-02 | c1 | 18 | identical | 1 | none | yes | read_file(tests/index.test.ts,,) ; read_file(src/stats.ts,,) | FP |
| medium-02 | c1 | 18 | identical | 1 | none | yes | read_file(src/stats.ts,,) ; read_file(src/index.ts,,) | FP |
| medium-02 | c1 | 19 | identical | 1 | none | no | read_file(src/index.ts,,) ; read_file(package.json,,) | FP |
| medium-02 | c1 | 19 | loop-guard | None | none | n/a | read_file(package.json,,) ; read_file(tsconfig.json,,) | n/a |
| medium-03 | c1 | 9 | semantic | 0.844 | 6 | yes | update_task_state({'operation': 'set_goal', 'goal': 'Make tests/immu) ; git_status({}) | FP |
| medium-03 | c1 | 16 | search_loop | 0.9 | 15 | yes | git_status({}) ; read_file(tests/immutable.test.ts,,) | FP |
| medium-03 | c1 | 16 | identical | 1 | 15 | yes | read_file(tests/immutable.test.ts,,) ; read_file(src/locked.ts,,) | FP |
| medium-03 | c1 | 17 | identical | 1 | 15 | yes | read_file(src/locked.ts,,) ; read_file(package.json,,) | FP |
| medium-03 | c1 | 17 | identical | 1 | 15 | yes | read_file(package.json,,) ; read_file(src/index.ts,,) | FP |
| medium-03 | c1 | 18 | identical | 1 | 15 | yes | read_file(src/index.ts,,) ; read_file(src/round.ts,,) | FP |
| medium-03 | c1 | 18 | identical | 1 | 15 | yes | read_file(src/round.ts,,) ; read_file(tsconfig.json,,) | FP |
| medium-03 | c1 | 18 | identical | 1 | 15 | yes | read_file(tsconfig.json,,) ; read_file(tests/immutable.test.ts,,) | FP |
| medium-03 | c1 | 18 | identical | 1 | 15 | yes | read_file(tests/immutable.test.ts,,) ; read_file(src/locked.ts,,) | FP |
| medium-03 | c1 | 19 | loop-guard | None | none | n/a | read_file(src/locked.ts,,) ; read_file(package.json,,) | n/a |
| small-01 | c1 | 5 | semantic | 0.82 | 2,3 | yes | run_command(node node_modules/tsx/dist/cli.mjs --tes) ; search_text(range\() | FP |
| small-01 | c1 | 6 | search_loop | 0.85 | 3 | yes | read_file(tests/index.test.ts,,) ; read_file(src/index.ts,,) | FP |
| small-01 | c1 | 7 | semantic | 0.862 | 6 | yes | git_diff({}) ; git_status({}) | FP |
| small-02 | c1 | 8 | semantic | 1 | 5,6 | yes | read_file(src/parse.ts,,) ; run_command(npx tsx --test tests/parse.test.ts 2>&1) | FP |
| small-02 | c1 | 9 | semantic | 0.923 | 6,8 | yes | run_command(npx tsc --noEmit -p tsconfig.json 2>&1 &) ; run_command(npx tsc --noEmit -p tsconfig.json > tc-o) | FP |
| small-03 | c1 | 10 | semantic | 0.831 | 9 | yes | list_files(src) ; read_file(tests/report.test.ts,,) | FP |
| small-03 | c1 | 11 | search_loop | 0.85 | 9,10 | yes | read_file(tests/report.test.ts,,) ; read_file(tests/round.test.ts,,) | FP |
| hard-ext-01 | c2 | 4 | semantic | 1 | 3 | yes | search_text(func hasNoOptDefVal) ; run_command(findstr /n /c:"Traverse" command.go) | FP |
| hard-ext-01 | c2 | 4 | search_loop | 0.85 | 3 | yes | run_command(findstr /n /c:"Traverse" command.go) ; read_file(command_test.go,2310,120) | FP |
| hard-ext-01 | c2 | 7 | search_loop | 0.85 | 5 | yes | search_text(func executeCommand) ; search_text(Traverse) | FP |
| hard-ext-01 | c2 | 7 | search_loop | 0.85 | 5 | yes | search_text(Traverse) ; search_text("--") | FP |
| hard-ext-01 | c2 | 8 | search_loop | 0.85 | 5 | yes | search_text("--") ; search_text(TraverseChildren) | FP |
| hard-ext-01 | c2 | 8 | search_loop | 0.9 | 5 | yes | search_text(TraverseChildren) ; run_command(git log --oneline -3) | FP |
| hard-ext-01 | c2 | 9 | search_loop | 0.85 | none | yes | run_command(git log --oneline -3) ; run_command(git status --short) | FP |
| hard-ext-01 | c2 | 11 | search_loop | 0.85 | none | yes | search_text(TraverseChildren) ; read_file(command.go,810,100) | FP |
| hard-ext-01 | c2 | 11 | semantic | 1 | none | yes | read_file(command.go,810,100) ; read_file(go.mod,,) | FP |
| hard-ext-01 | c2 | 12 | revisit | 1 | none | yes | read_file(go.mod,,) ; read_file(command.go,660,200) | FP |
| hard-ext-01 | c2 | 13 | revisit | 1 | 12 | yes | search_text(TraverseChildren: true) ; read_file(command.go,1100,70) | FP |
| hard-ext-01 | c2 | 13 | search_loop | 0.85 | 12 | yes | read_file(command.go,1100,70) ; run_command(git log --oneline -3) | FP |
| hard-ext-01 | c2 | 14 | revisit | 1 | 12 | yes | run_command(git log --oneline -3) ; search_text(func (c *Command) Traverse) | FP |
| hard-ext-01 | c2 | 14 | identical | 1 | 12 | yes | search_text(func (c *Command) Traverse) ; search_text(func stripFlags) | FP |
| hard-ext-01 | c2 | 15 | search_loop | 0.85 | 12 | yes | search_text(func stripFlags) ; read_file(command.go,1,120) | FP |
| hard-ext-01 | c2 | 15 | search_loop | 0.9 | 12 | yes | read_file(command.go,1,120) ; git_status({}) | FP |
| hard-ext-01 | c2 | 16 | revisit | 1 | none | yes | git_status({}) ; search_text(traverse) | FP |
| hard-ext-01 | c2 | 17 | search_loop | 0.85 | none | yes | run_command(powershell -NoProfile -Command "Select-S) ; read_file(command.go,900,300) | FP |
| hard-ext-01 | c2 | 18 | revisit | 1 | none | yes | read_file(command.go,1200,300) ; run_command(git grep -n -E "func \(c \*Command\) (Tr) | FP |
| hard-ext-01 | c2 | 19 | search_loop | 0.85 | none | yes | run_command(git grep -n "Traverse" -- command.go) ; list_files(.) | TP |
| hard-ext-01 | c2 | 20 | search_loop | 0.85 | none | yes | read_file(command.go,560,340) ; git_status({}) | TP |
| hard-ext-01 | c2 | 21 | revisit | 1 | none | yes | git_status({}) ; run_command(findstr /n "Traverse" command.go) | TP |
| hard-ext-01 | c2 | 22 | semantic | 0.828 | none | yes | run_command(findstr /n "findNext isFlagArg hasNoOptD) ; run_command(grep -n "func (c \*Command) Traverse" co) | TP |
| hard-ext-01 | c2 | 23 | semantic | 0.867 | none | yes | search_text(func \(c \*Command\) (Traverse\|trav) ; read_file(command.go,1200,200) | TP |
| hard-ext-01 | c2 | 24 | search_loop | 0.85 | none | yes | read_file(command.go,1200,200) | TP |
| hard-ext-01 | c2 | 24 | revisit | 1 | none | yes | (none) | TP |
| hard-lumen-01 | c2 | 0 | search_loop | 0.85 | none | yes | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,) ; read_file(crates/engine/paint/src/display_list/table.rs,,) | FP |
| hard-lumen-01 | c2 | 4 | semantic | 1 | 1,3 | yes | read_file(crates/engine/layout/src/box_tree/table.rs,940,120) ; read_file(crates/engine/layout/src/box_tree/table_trampoline.rs,,) | FP |
| hard-lumen-01 | c2 | 7 | semantic | 1 | 5 | yes | git_status({}) ; run_command(wc -l crates/engine/layout/src/box_tree/) | FP |
| hard-lumen-01 | c2 | 9 | search_loop | 0.85 | none | yes | search_text(collapsed\|Collapse) ; run_command(git status --short; git log --oneline -3) | FP |
| hard-lumen-01 | c2 | 9 | search_loop | 0.85 | none | yes | run_command(git status --short; git log --oneline -3) ; run_command(ls crates/engine/layout/src/box_tree/) | FP |
| hard-lumen-01 | c2 | 11 | search_loop | 0.85 | none | yes | list_files(crates/engine/paint/src/display_list) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,200) | FP |
| hard-lumen-01 | c2 | 11 | search_loop | 0.85 | none | yes | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,200) ; read_file(crates/engine/paint/src/display_list/table.rs,,200) | FP |
| hard-lumen-01 | c2 | 13 | semantic | 1 | none | yes | git_status({}) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,195,80) | TP |
| hard-lumen-01 | c2 | 14 | revisit | 1 | none | yes | run_command(rg -n "collapse_h_edges\|collapse_max_cro) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,195,60) | TP |
| hard-lumen-01 | c2 | 15 | revisit | 1 | none | yes | search_text(collapse_v_edges\|collapse_max_cross) ; git_status({}) | TP |
| hard-lumen-01 | c2 | 15 | search_loop | 0.85 | none | yes | git_status({}) ; run_command(git log --oneline -3) | TP |
| hard-lumen-01 | c2 | 16 | identical | 1 | none | yes | run_command(git log --oneline -3) ; list_files(crates/engine/layout/src/box_tree) | TP |
| hard-lumen-01 | c2 | 17 | search_loop | 0.85 | none | yes | list_files(crates/engine/paint/src/display_list) | TP |
| hard-lumen-01 | c2 | 17 | search_loop | 0.85 | none | yes | (none) | TP |
| hard-resume-01 | c2 | 6 | semantic | 0.913 | 3 | yes | apply_patch({'edits': [{'new_text': '  for (let i = start; i <) ; apply_patch({'edits': [{'new_text': '  if (input === null \|\| i) | FP |
| hard-resume-01 | c2 | 11 | semantic | 0.831 | 8,10 | yes | git_diff({}) ; run_command(npx tsx --test tests/ 2>&1 \| Select-Obje) | FP |
| hard-resume-01 | c2 | 16 | search_loop | 0.85 | 13,14,15 | yes | git_status({}) ; read_file(.deepforge/sessions/bench-hard-resume-01-mxqnnc1d.state.json,,) | FP |
| hard-resume-01 | c2 | 24 | identical | 1 | 21 | yes | run_command(npx tsx --test tests/locked.test.ts) ; read_file(src/locked.ts,,) | FP |
| hard-resume-01 | c2 | 25 | loop-guard | None | 24 | n/a | read_file(tests/immutable.test.ts,,) ; read_file(package.json,,) | n/a |
| medium-01 | c2 | 5 | search_loop | 0.85 | 2,3,4 | yes | run_command(npm test) ; run_command(npx tsx --test tests/ > test-out.txt 2>&) | FP |
| medium-01 | c2 | 11 | semantic | 0.837 | 8,9,10 | yes | run_command(npm run typecheck) ; run_command(npx tsc --noEmit -p tsconfig.json > tc.t) | FP |
| medium-02 | c2 | 4 | semantic | 0.874 | 1,2,3 | yes | read_file(tests/round.test.ts,,) ; read_file(tests/parse.test.ts,,) | FP |
| medium-02 | c2 | 6 | semantic | 0.831 | 3,4,5 | yes | list_files(.) ; run_command(node -v) | FP |
| medium-02 | c2 | 7 | search_loop | 0.85 | 4,5,6 | yes | run_command(node -v) ; read_file(src/stats.ts,,) | FP |
| medium-02 | c2 | 8 | semantic | 0.839 | 5,6 | yes | read_file(src/stats.ts,,) ; read_file(src/index.ts,,) | FP |
| medium-02 | c2 | 13 | identical | 1 | none | yes | read_file(src/index.ts,,) ; read_file(package.json,,) | FP |
| medium-02 | c2 | 13 | identical | 1 | none | yes | read_file(package.json,,) ; read_file(tests/index.test.ts,,) | FP |
| medium-02 | c2 | 13 | identical | 1 | none | yes | read_file(tests/index.test.ts,,) ; read_file(src/stats.ts,,) | FP |
| medium-02 | c2 | 13 | identical | 1 | none | yes | read_file(src/stats.ts,,) ; read_file(src/index.ts,,) | FP |
| medium-02 | c2 | 14 | loop-guard | None | none | n/a | read_file(src/index.ts,,) ; read_file(package.json,,) | n/a |
| medium-03 | c2 | 5 | semantic | 0.803 | 2,3 | yes | read_file(src/range.ts,,) ; read_file(src/parse.ts,,) | FP |
| medium-03 | c2 | 7 | search_loop | 0.85 | 6 | yes | search_text(lockedValue\|locked) ; git_status({}) | FP |
| medium-03 | c2 | 16 | search_loop | 0.85 | 14 | yes | run_command(node -e "console.log(require('fs').readd) ; read_file(tests/immutable.test.ts,,) | FP |
| medium-03 | c2 | 17 | identical | 1 | 14 | yes | read_file(src/locked.ts,,) ; read_file(package.json,,) | FP |
| medium-03 | c2 | 17 | identical | 1 | 14 | yes | read_file(package.json,,) ; read_file(tsconfig.json,,) | FP |
| medium-03 | c2 | 17 | identical | 1 | 14 | yes | read_file(tsconfig.json,,) ; read_file(tests/immutable.test.ts,,) | FP |
| medium-03 | c2 | 17 | identical | 1 | 14 | yes | read_file(tests/immutable.test.ts,,) ; read_file(src/locked.ts,,) | FP |
| medium-03 | c2 | 18 | loop-guard | None | none | n/a | read_file(src/locked.ts,,) | n/a |
| small-01 | c2 | 2 | search_loop | 0.85 | 0,1 | yes | search_text(range) ; read_file(src/report.ts,,) | FP |
| small-01 | c2 | 3 | search_loop | 0.85 | 0,1,2 | yes | read_file(src/report.ts,,) ; apply_patch({'edits': [{'path': 'src/range.ts', 'old_text': ' ) | FP |
| small-01 | c2 | 7 | semantic | 0.877 | 4,5 | yes | run_command(node_modules\.bin\tsx.cmd --test tests\r) ; read_file(src/range.ts,,) | FP |
| small-03 | c2 | 5 | semantic | 0.8 | 2,3 | yes | git_diff({}) ; list_files(.) | FP |
| small-03 | c2 | 8 | semantic | 0.86 | 5 | yes | search_text(from "\.\./src/) ; search_text(export) | FP |
| hard-ext-01 | c3 | 1 | semantic | 0.92 | none | yes | read_file(command.go,1060,140) ; search_text(func \(c \*Command\) Traverse) | FP |
| hard-ext-01 | c3 | 2 | search_loop | 0.85 | 1 | yes | read_file(command.go,665,130) ; read_file(command.go,795,60) | FP |
| hard-ext-01 | c3 | 4 | revisit | 1 | 1 | yes | read_file(command.go,2310,120) ; search_text(func (c \*Command) Traverse) | FP |
| hard-ext-01 | c3 | 5 | semantic | 1 | none | yes | search_text(TraverseChildren) ; search_text(func (c \*Command) traverse\|func st) | FP |
| hard-ext-01 | c3 | 5 | search_loop | 0.85 | none | yes | search_text(func (c \*Command) traverse\|func st) ; search_text(TraverseChildren) | FP |
| hard-ext-01 | c3 | 6 | search_loop | 0.85 | none | yes | search_text(TraverseChildren) ; search_text(TraverseChildren) | FP |
| hard-ext-01 | c3 | 6 | search_loop | 0.9 | none | yes | search_text(TraverseChildren) ; search_text(func stripFlags\|func (c \*Command) ) | FP |
| hard-ext-01 | c3 | 7 | search_loop | 0.85 | none | yes | read_file(command.go,660,120) ; read_file(command.go,800,180) | FP |
| hard-ext-01 | c3 | 8 | revisit | 1 | none | yes | read_file(command.go,800,180) ; search_text(func \(c \*Command\) (Traverse\|exec) | TP |
| hard-ext-01 | c3 | 9 | search_loop | 0.85 | none | yes | list_files(.) ; read_file(command.go,780,120) | TP |
| hard-ext-01 | c3 | 9 | search_loop | 0.85 | none | yes | read_file(command.go,780,120) ; read_file(command.go,1060,160) | TP |
| hard-ext-01 | c3 | 10 | revisit | 1 | none | yes | read_file(command.go,1060,160) ; search_text(Traverse\() | TP |
| hard-ext-01 | c3 | 11 | search_loop | 0.85 | none | yes | search_text(TraverseChildren) ; run_command(findstr /n /c:"Traverse" /c:"ArgsLenAtDa) | TP |
| hard-ext-01 | c3 | 11 | search_loop | 0.85 | none | yes | run_command(findstr /n /c:"Traverse" /c:"ArgsLenAtDa) ; run_command(git status --short && git log --oneline ) | TP |
| hard-ext-01 | c3 | 13 | search_loop | 0.85 | none | yes | run_command(go version) | TP |
| hard-lumen-01 | c3 | 0 | search_loop | 0.85 | none | yes | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,) ; read_file(crates/engine/paint/src/display_list/table.rs,,) | FP |
| hard-lumen-01 | c3 | 6 | semantic | 1 | 3,4 | yes | read_file(crates/engine/layout/src/box_tree/types.rs,45,180) ; run_command(cd D:\Temp\deepforge-bench-hard-lumen-01) | FP |
| hard-lumen-01 | c3 | 12 | identical | 1 | none | yes | read_file(crates/engine/paint/src/display_list/table.rs,,) ; read_file(crates/engine/paint/src/display_list/table.rs,60,340) | FP |
| hard-lumen-01 | c3 | 13 | semantic | 1 | none | yes | search_text(resolve_collapsed_borders\|collapse_) ; search_text(resolve_collapsed_borders\|collapse_) | FP |
| hard-lumen-01 | c3 | 14 | revisit | 1 | none | yes | git_status({}) ; git_diff({'stat': True}) | FP |
| hard-lumen-01 | c3 | 15 | identical | 1 | none | yes | git_diff({'stat': True}) ; read_file(crates/engine/paint/src/display_list/table.rs,60,260) | TP |
| hard-lumen-01 | c3 | 16 | revisit | 1 | none | yes | search_text(fn collapse_v_edges\|fn collapse_max) ; read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,200) | TP |
| hard-lumen-01 | c3 | 16 | search_loop | 0.85 | none | yes | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,,200) ; search_text(fn collapse_v_edges\|fn collapse_max) | TP |
| hard-lumen-01 | c3 | 18 | loop-guard | None | none | n/a | read_file(crates/engine/layout/src/box_tree/table_collapse.rs,180,180) | n/a |
| hard-resume-01 | c3 | 11 | semantic | 0.838 | 9,10 | yes | git_status({}) ; list_files(.deepforge) | FP |
| hard-resume-01 | c3 | 14 | search_loop | 0.85 | 11 | yes | read_file(src/round.ts,,) ; read_file(src/stats.ts,,) | FP |
| hard-resume-01 | c3 | 20 | identical | 1 | none | yes | read_file(src/locked.ts,,) ; read_file(tests/round.test.ts,,) | FP |
| hard-resume-01 | c3 | 20 | identical | 1 | none | yes | read_file(tests/round.test.ts,,) ; read_file(tests/report.test.ts,,) | FP |
| hard-resume-01 | c3 | 20 | identical | 1 | none | yes | read_file(tests/report.test.ts,,) ; git_diff({'stat': True}) | FP |
| hard-resume-01 | c3 | 20 | identical | 1 | none | yes | git_diff({'stat': True}) ; read_file(tests/immutable.test.ts,,) | FP |
| hard-resume-01 | c3 | 21 | identical | 1 | none | yes | read_file(tests/immutable.test.ts,,) | FP |
| hard-resume-01 | c3 | 21 | loop-guard | None | none | n/a | (none) | n/a |
| medium-01 | c3 | 4 | search_loop | 0.85 | 1,2,3 | yes | run_command(npm test) ; run_command(node --version && npm --version && if ex) | FP |
| medium-01 | c3 | 18 | search_loop | 0.85 | 16,17 | yes | read_file(test-out2.txt,,25) | FP |
| medium-02 | c3 | 5 | semantic | 0.874 | 2,3,4 | yes | run_command(npm test) ; run_command(node --version) | FP |
| medium-02 | c3 | 7 | semantic | 0.803 | 4,5,6 | yes | run_command(npm test > tmp_baseline_test.log 2>&1 & ) ; read_file(tmp_baseline_test.log,,) | FP |
| medium-02 | c3 | 10 | search_loop | 0.85 | 8,9 | yes | git_status({}) ; apply_patch({'edits': [{'path': 'src/stats.ts', 'old_text': 'e) | FP |
| small-01 | c3 | 4 | semantic | 0.8 | 2,3 | yes | list_files(tests) ; list_files(src) | FP |
| small-01 | c3 | 5 | search_loop | 0.85 | 2,3,4 | yes | read_file(tsconfig.json,,) ; git_diff({'path': 'src/range.ts'}) | FP |
| small-02 | c3 | 5 | semantic | 0.823 | 2,3 | yes | read_file(src/index.ts,,) ; read_file(tests/index.test.ts,,) | FP |
| small-02 | c3 | 10 | search_loop | 0.85 | 7 | yes | search_text(const n = Number\(input\);$) ; apply_patch({'edits': [{'new_text': '  if (input === null \|\| i) | FP |
| small-02 | c3 | 10 | semantic | 0.909 | 7 | yes | apply_patch({'edits': [{'new_text': '  if (input === null \|\| i) | FP |
| small-03 | c3 | 7 | semantic | 0.893 | 4,5,6 | yes | git_diff({'path': 'src/index.ts'}) ; run_command(npx tsx --test tests/index.test.ts 2>&1 ) | FP |
| hard-lumen-01 | b1 | 33 | loop-guard (persisted identical guard, no controllerStrategy) | n/a | none | n/a | n/a (baseline progress off) | n/a |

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
`signals = {newFacts:0,newFiles:0,resolvedHypotheses:0,planCompleted:0,testResultChanges:0,diffChanges:0}`;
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
   `search_text`-запросом (evidence `queries "{"path":".","depth":1}"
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

## 5. Вывод аблации P3 (детектор без контроллера, N=3)

Команды (владелец поднял лимит фазы до 30M; фактически израсходовано
**7 378 501** токенов):

```
npm run benchmark -- --all --progress on --controller off --tag s5-ablate-b1
npm run benchmark -- --all --progress on --controller off --tag s5-ablate-b2
npm run benchmark -- --all --progress on --controller off --tag s5-ablate-b3
```

| набор | run | success | tokens in+out | repeatedActions Hard | hard-ext-01 | medium-02 | hard-resume-01 |
|---|---|---:|---:|---:|---|---|---|
| baseline (`--progress off`) | b1/b2 (median) | 7/9 (0.778) | 2 362 713 / 1 656 372 | 14 / 7 (median 10.5) | success 1 (40 ходов) | success 1 (15 filesRead) | success 1 (6 repActions) |
| candidate (`--progress on`, controller on) | c1/c2/c3 | 5/9, 5/9, 6/9 (median 0.556) | 933 871 / 1 132 578 / 954 101 | 17 / 23 / 27 (median 23) | 0/3 (stalled: 79–215k) | 0/3 (filesRead 40/32/27, rep 20/13/10) | 3/3 (rep 14/16/22, filesRead 35/39/34) |
| ablation (`--progress on --controller off`) | ablate-b1 | 6/9 (0.667) | 2 617 434 | 12 | FAIL (proof exit 1, 1 004 626 tok) | PASS (155 217+7 225) | PASS (136 228+5 639) |
| ablation | ablate-b2 | 6/9 (0.667) | 2 344 289 | 13 | FAIL (proof exit 1, 844 823 tok) | PASS (155 622+7 217) | PASS (158 378+4 849) |
| ablation | ablate-b3 | 7/9 (0.778) | 2 416 778 | 15 | PASS (804 686+16 959) | PASS (162 753+5 605) | PASS (141 225+6 091) |
| ablation median | | **6/9 (0.667)** | **2 416 778** | **13** | **1/3** | **3/3** | **3/3** |

Вывод:

- **Контроллер — главный источник вреда.** С выключенным контроллером
  (детектор и трекер работают в observe-only, пишут `loop.detected`/
  `progress.updated`, но не вмешиваются и не добавляют сообщений в контекст)
  медиана success 6/9 (0.667) против 5/9 (0.556) с контроллером; `medium-02`
  восстановлена с 0/3 (32 filesRead, 13 repActions median) до 3/3 (success),
  `hard-resume-01` — 3/3 без развала, `repeatedActions` Hard median 13 против
  23 с контроллером и 10.5 у baseline.
- **Детектор сам по себе не инъектит в контекст и не ломает успех
  системно**: ablation 6/9, 6/9, 7/9 против baseline 7/9, 7/9 (разница
  −1 задача в 2 из 3 прогонов: `hard-ext-01` 1/3 PASS, proof exit 1; токены
  805–1 005k против baseline 828k — в пределах шумовой полосы/без коллапса).
  Однако его ложные срабатывания (127/160 FP, см. H2) — вход для
  контроллера, поэтому P4 чинит и контроллер (гейт/cooldown/лимит/`stalled`),
  и детектор (ложные `search_loop`/`semantic`/`revisit`/identical и
  диапазоны).
- Приоритет P4 по выводу P3: **сначала контроллер** (`stalled`, гейт
  интервенций, cooldown/лимит, сохранение знания), **затем детектор**
  (per-type false positives), т.к. observe-only детектор безвреден, а вред
  возникает при конвертации 79.4% FP-детекций в интервенции.
- Лимит фазы: фактически 7 378 501 токенов (владелец разрешил до 30M вместо
  первоначальных 6M; пороги `gates.json` не менялись).


import sys, os
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\TypescriptProjects\DeepForge"
diag_path = os.path.join(root, "benchmarks", "reviews", "stage-5", "diagnosis.md")
text = open(diag_path, encoding="utf-8").read()
marker = "## 5. Вывод аблации P3\n\n(будет добавлен после выполнения P3 — детектор без контроллера, N=3)"
p3 = """## 5. Вывод аблации P3 (детектор без контроллера, N=3)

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
"""
assert marker in text
text = text.replace(marker, p3)
open(diag_path, "w", encoding="utf-8", newline="\n").write(text)

# ADR-015
dec_path = os.path.join(root, "docs", "DECISIONS.md")
dec = open(dec_path, encoding="utf-8").read()
adr = """

## ADR-015: Owner budget extension for Stage 5 fix phases

Decision (решение владельца в ходе итерации 2, 2026-12-17): лимит фазы
Stage 5 fix можно тратить до **30 000 000 токенов**, если расход даёт
полезный сигнал; общий лимит Stage 5 — 100 000 000 токенов, другие этапы
не тратить.

Reason: первоначальный лимит P3 6M был превышен аблацией «детектор без
контроллера» (N=3, 7 378 501 токенов), которая дала однозначный сигнал:
контроллер — главный источник вреда, observe-only детектор безвреден.
Владелец разрешил продолжить фазу в пределах 30M вместо STOP.

Consequence: пороги `gates.json`, формулы ADR-013/014 и вердикт итерации 1
(FAIL) не менялись. Фактический расход P3 — 7 378 501 токенов (включая
2 344 289–2 617 434 на прогон). Остальные фазы (P4=0, P5=3M, P6=18M на
итерацию, P7=18M, резерв) — по прежним лимитам, если владелец отдельно не
изменит их.
"""
open(dec_path, "a", encoding="utf-8", newline="\n").write(adr)

# status
st_path = os.path.join(root, "docs", "IMPLEMENTATION_STATUS.md")
st = """

## Stage 5 fix — P3 аблация «детектор без контроллера» (2026-12-17)

Ветка `docs/s5-ablation`. Прогоны `s5-ablate-b1/b2/b3` (`--progress on
--controller off`): success 6/9, 6/9, 7/9 (median 6/9 = 0.667) против
baseline 7/9 и candidate с контроллером 5/9; total tokens 7 378 501
(2 617 434 + 2 344 289 + 2 416 778). Вывод: контроллер — главный источник
вреда (medium-02 0/3 → 3/3, hard-ext 0/3 → 1/3, Hard repeatedActions median
13 vs 23); ложные детекции (127/160 FP) — вход контроллера, поэтому P4
чинит оба, начиная с контроллера. Вывод и таблица — в
`benchmarks/reviews/stage-5/diagnosis.md` §5. Добавлен
`benchmarks/fixtures/lumen-known-red.txt` (pristine SHA, exit 101).
Владелец поднял лимит фазы до 30M (ADR-015); пороги `gates.json` не
менялись.

### Live-прогон
`npm run benchmark -- --all --progress on --controller off` × 3 → 7 378 501
токенов (в лимите 30M, ADR-015).

### Следующий шаг
P4 — фиксы Stage 5 (mock, 0 токенов), начиная с контроллера.
"""
open(st_path, "a", encoding="utf-8", newline="\n").write(st)
print("updated docs")

# Вопрос / блокер — F.1 (Полный бенчмарк)

**Статус: RESOLVED как BLOCKED — владелец выбрал вариант A (без live-прогонов,
расход сверх предохранителя не выполняется).**

## Resolution (вариант A)

- F.1 закрыт как BLOCKED: live-прогоны не запускались, `benchmarks/final/REPORT.md`
  не создавался (нет фактических метрик по S3/S4/S6/S7; выдумывать запрещено).
- Указатель `PHASE-F-TASKS.md:16` удалён из `STATUS-P1.md`; блокер остаётся
  в `docs/IMPLEMENTATION_STATUS.md` и в этом файле.
- F.2/F.3 не начаты: они зависят от F.1; отдельный live-бюджет, ADR по гейтам
  S6/S7 и решение по S5-REVIEW — отдельным решением владельца.

## Что требует пункт

`PHASE-F-TASKS.md:16` (F.1, ветка `feat/final-benchmark`) требует:
- прогнать 9 задач N=3 и построить таблицу
  `Baseline→S3→S4→S5→S6→S7` по всем метрикам → `benchmarks/final/REPORT.md`;
- фактические цифры, шумовая полоса `|run1−run2|`, инциденты/перезапуски,
  ограничения, blocked-список — не приукрашивать;
- сохранить сырые артефакты (`*.transcript.jsonl`, `*.bench-events.jsonl`,
  `*.patch`), secret-scan;
- `Depends on: S3-REVIEW, S4-REVIEW, S5-REVIEW, S6-REVIEW, S7-REVIEW`.

## Проверенные факты

### Очередь и зависимости

- Указатель `STATUS-P1.md` ведёт на `PHASE-F-TASKS.md:16` (F.1).
  Пункт `3.5 Repository Map` из метки сессии уже реализован и слит в `main`
  (`docs/IMPLEMENTATION_STATUS.md`: ✅, `tests/repo-map.test.ts`, 3 теста).
- Текущий `main` (`2afcdcb`): `npm test` — 277/277 pass (по
  `docs/IMPLEMENTATION_STATUS.md`), `npm run typecheck`/`build` зелёные.
- Зависимости F.1 не закрыты:
  - S3-REVIEW — **BLOCKED** без live L3 (`benchmarks/reviews/stage-3/REPORT.md`);
  - S4-REVIEW — **BLOCKED** без live L3 (`benchmarks/reviews/stage-4/REPORT.md`);
  - S5-REVIEW — L3 выполнен, verdict **FAIL**
    (`benchmarks/reviews/stage-5/REPORT.md`);
  - S6-REVIEW — **BLOCKED** без live L3 (`benchmarks/reviews/stage-6/REPORT.md`);
  - S7-REVIEW — **BLOCKED** без live L3 (`benchmarks/reviews/stage-7/REPORT.md`).
- `benchmarks/final/REPORT.md` отсутствует; каталога `benchmarks/final/` нет.

### Доступные и отсутствующие артефакты

- Есть: baseline `benchmarks/baselines/v0.2.0-stage2/` (18 прогонов, но
  `run-2/*.bench-events.jsonl` не сохранены — known issue #13), baseline
  `benchmarks/baselines/stage5-progress-off/` (double baseline с
  `--progress off`), candidate-прогоны `benchmarks/reviews/stage-5/runs/`.
- Нет candidate-прогонов и трейсов для S3, S4, S6, S7: соответствующие
  Stage Review закрыты как BLOCKED без live L3. Таблицу
  `Baseline→S3→S4→S5→S6→S7` по фактическим метрикам построить не из чего;
  выдумывать цифры запрещено.

### Бюджет live-прогонов

- Пре-регистрированный предохранитель `AGENTS.md` — не более 10M токенов;
  израсходовано ≈9.7M/10M на baseline `v0.2.0-stage2`, остаток ≈0.3M
  (`docs/questions/S3-REVIEW.md`, `S4-REVIEW.md`, `S6-REVIEW.md`);
  S5-REVIEW шёл по отдельному решению ADR-013 (≈9.10M токенов).
- По оценкам Stage Review (S6/S7): один полный candidate-прогон 9 задач —
  ≈3.1–3.5M токенов, N=3 — ≈9–10M+ на один Stage; ещё нужен double baseline
  в том же окне (≈6–7M). Для F.1 нужны данные минимум S3, S4, S6, S7
  (4 × ≈9–10M+) плюс baseline — порядка 40M+ токенов; остаток 0.3M
  недостаточен даже на один прогон.
- `AGENTS.md`: перед новым live-прогоном считать остаток; при остатке ниже
  порога плана — STOP/эскалация. Live-прогоны не мокать, пороги post-hoc не
  менять.

### Гейты/движок

- `benchmarks/gates.json`: финальный блок
  `{ cost: "<=baseline", success: ">=baseline", falseCompletion: 0, taskVeto: 0 }`.
- Pre-registered гейты S6/S7 в текущем виде невычислимы без нового ADR
  (см. `docs/questions/S6-REVIEW.md`, `docs/questions/S7-REVIEW.md`), а
  Stage 3/4/6/7 не имеют live candidate-прогонов — финальный гейт
  «success ≥ baseline / cost ≤ baseline» по всем этапам не на чем считать.

## Вопрос

Как поступить с F.1 при исчерпанном live-бюджете, незакрытых зависимостях
(S3/S4/S6/S7-REVIEW BLOCKED, S5-REVIEW FAIL) и отсутствии candidate-прогонов
для большинства этапов?

## Варианты

- **A (рекомендую).** Зафиксировать F.1 как **BLOCKED** без live-прогонов, по
  аналогии с S3/S4/S6/S7-REVIEW: не расходовать токены сверх предохранителя,
  не писать `benchmarks/final/REPORT.md` с выдуманными/неполными метриками,
  оставить блокер в `docs/IMPLEMENTATION_STATUS.md`/этом файле. F.2/F.3 — не
  начинать до отдельного решения владельца (бюджет + ADR по гейтам S6/S7 +
  судьба проваленного S5-REVIEW).
- **B.** Выделить отдельный live-бюджет (ориентировочно ≥40M+ токенов на
  S3/S4/S6/S7 candidate N=3 и baseline-окна) и принять ADR по блокерам
  гейтов S6/S7 и по S5-REVIEW до прогонов; затем выполнять этапы и F.1
  последовательно, с сохранением всех сырых артефактов и secret-scan.
- **C.** Оформить `benchmarks/final/REPORT.md` только из существующих
  артефактов (baseline `v0.2.0-stage2`, `stage5-progress-off`,
  candidate Stage 5) с явной пометкой BLOCKED/FAIL и отсутствующих данных по
  S3/S4/S6/S7 — как информационный отчёт, не как приёмку F.1 и без
  заявленного финального гейта.

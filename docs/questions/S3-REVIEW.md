# Вопрос / блокер — S3-REVIEW (Stage 3 Review)

**Статус: RESOLVED как BLOCKED — владелец выбрал вариант A (без live-прогонов,
расход сверх 10M не выполняется).**

## Resolution (вариант A)

- S3-REVIEW закрыт как BLOCKED: L3 live-прогоны не запускались, Stage 3 не
  считается принятым по L3.
- Зафиксирован отчёт-заглушка с фактами блокера:
  `benchmarks/reviews/stage-3/REPORT.md` (без выдуманных метрик и без
  фальшивого verdict).
- L2-probe и возможный дополнительный live-бюджет — отдельным решением/
  пунктом (Stage 4 стартует с зависимостью от 3.10/0.5 по очереди).
- Указатель `STAGE3-TASKS.md:190` удалён из `STATUS-P1.md`; блокер остаётся
  в `docs/IMPLEMENTATION_STATUS.md` и в этом файле.

---

## Исходная эскалация

## Что требует пункт

`STAGE3-TASKS.md:190` (S3-REVIEW) требует:
- L2 probes в CI: kill-resume reReadRatio ≤ 20%, микробюджет — якоря 10/10,
  corrupt task-state → fail-safe;
- L3 live Stage Review: N=3 live-прогона, медиана, двойной baseline
  (шумовая полоса), target/guard/wiring/veto по `benchmarks/gates.json`;
- артефакт `benchmarks/reviews/stage-3/REPORT.md` с фактическими цифрами,
  все probe зелёные, PR в `main`.

## Проверенные факты

- По `docs/questions/0.4.md` Addendum 6 и
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md`: израсходовано ≈9.7M
  токенов из пре-регистрированного предохранителя 10M; остаток ≈0.3M.
  Повторный live-прогон baseline запрещён без отдельного решения владельца.
- Стоимость даже одного полного candidate-прогона 9 задач по baseline
  артефактам: run-1 — 3 549 402 in / 51 605 out, run-2 — 3 136 821 in /
  56 464 out. N=3 candidate-прогона потребуют ориентировочно ~10M токенов —
  существенно больше остатка 0.3M.
- `AGENTS.md` требует: перед новым live-прогоном считать остаток и при
  остатке ниже порога плана — STOP/эскалация; пороги `gates.json` и task JSON
  не менять.
- Отдельно: `scripts/benchmark.ts` сохраняет патчи и транскрипты hard-задач,
  но не `*.trace.jsonl` и не `*.bench-events.jsonl` (known issue #13).
  Для L3 wiring-гейта (`taskstate.updated`, `context.compacted`, `resume`)
  нужны trace-артефакты candidate-прогонов, т.е. перед live-прогоном нужна
  доработка сбора артефактов раннера либо ручной сбор trace из workspace.
- L2-покрытие на момент эскалации: `tests/compaction.test.ts` (10/10 якорей
  в state и context), `tests/task-state.test.ts` («corrupt state fails
  safe»), `tests/resume.test.ts` (kill-resume без повторного чтения);
  отдельные `probes.json` и пороговый reReadRatio ≤ 20% как CI-probe ещё
  не оформлены.

## Вопрос

Как поступить с S3-REVIEW при исчерпанном бюджете baseline?

## Варианты

- **A. Зафиксировать S3-REVIEW как BLOCKED (без live L3)** — не расходовать
  токены сверх предохранителя; оформить L2-probe и blocked-отчёт отдельным
  решением/пунктом. Stage 3 не считается принятым по L3.
- **B. Выделить дополнительный live-бюджет** на N=3 candidate-прогона
  (~10M+ токенов) и разрешить доработку раннера для сохранения trace-файлов;
  после этого выполнить L3 и записать `benchmarks/reviews/stage-3/REPORT.md`.
- **C. Ограниченный L3-прогон** (например, только small/medium или N<3) с
  явным отказом от полного Stage Review — не соответствует `ACCEPTANCE.md`
  (N=3, все задачи, медиана) и может использоваться только как
  информационный, не как приёмка этапа.

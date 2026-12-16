# Вопрос / блокер — S4-REVIEW (Stage 4 Review)

**Статус: RESOLVED как BLOCKED — владелец выбрал вариант A (без live-прогонов,
расход сверх 10M не выполняется).**

## Resolution (вариант A)

- S4-REVIEW закрыт как BLOCKED: L3 live-прогоны не запускались, Stage 4 не
  считается принятым по L3.
- Зафиксирован отчёт-заглушка с фактами блокера:
  `benchmarks/reviews/stage-4/REPORT.md` (без выдуманных метрик и без
  фальшивого verdict).
- L2-probe и возможный дополнительный live-бюджет — отдельным решением/
  пунктом (Stage 5 стартует по очереди из `STATUS-P1.md`).
- Указатель `STAGE4-TASKS.md:90` удалён из `STATUS-P1.md`; блокер остаётся
  в `docs/IMPLEMENTATION_STATUS.md` и в этом файле.

---

## Исходная эскалация

## Что требует пункт

`STAGE4-TASKS.md:90` (S4-REVIEW) требует по протоколу приёмки
(`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe (L2): «готово» без тестов → `not_completed`, работа продолжается;
  битый evidenceId → блок; out-of-scope → блок; pre-existing без baseline →
  не принимается; false-completion-probe: `falseCompletion=0` во всех N прогонах.
- Target (L3): evidence-покрытие 100% завершённых (аудит-скрипт резолвит
  evidenceIds); Regression Rate ≤ baseline.
- Guard (L3): completion rate на Small/Medium не обрушился; ходы ≤ +25%;
  нет вечных `not_completed`.
- Wiring (L3): `completion.checked` на каждом text-only ответе; `test.run`
  на Hard.
- Артефакт `benchmarks/reviews/stage-4/REPORT.md` с фактическими цифрами и
  шумовой полосой; все probe зелёные; PR в `main`.

## Проверенные факты

- L1: `npm test` → 213/213 pass (включая `tests/completion-verifier.test.ts`
  — 10 тестов: `blocks done without tests`, `blocks dangling evidenceId`,
  `blocks out-of-scope diff`, `pre-existing only with baseline evidence`,
  `caps verification retries`; `tests/test-runner.test.ts`,
  `tests/policy.test.ts` и остальные Stage 4 тесты).
- По `docs/questions/S3-REVIEW.md` и
  `benchmarks/baselines/v0.2.0-stage2/REPORT.md`: израсходовано ≈9.7M
  токенов из пре-регистрированного предохранителя 10M; остаток ≈0.3M.
  Владелец выбрал вариант A для S3-REVIEW: live-прогоны сверх 10M не
  выполняются.
- Стоимость одного полного candidate-прогона 9 задач по baseline-артефактам
  ≈3.1–3.5M токенов; N=3 candidate-прогона требуют ≈10M+ токенов —
  существенно больше остатка ≈0.3M.
- `AGENTS.md` требует: перед новым live-прогоном считать остаток и при
  остатке ниже порога плана — STOP/эскалация; пороги `gates.json` и task JSON
  не менять.
- Candidate-прогоны Stage 4 не запускались; candidate results, traces и
  probes отсутствуют. `npm run acceptance -- --stage 4` без них не может
  построить verdict.
- Runner сохраняет `bench-events.jsonl`, но не `*.trace.jsonl` (known issue
  #13), а для L3 wiring-гейта Stage 4 (`completion.checked` на каждом
  text-only ответе, `test.run` на Hard) нужны trace-артефакты candidate-
  прогонов.
- L2-probe как отдельный формальный артефакт (`benchmarks/reviews/stage-4/
  probes.json`) не оформлялся; соответствующие проверки присутствуют в
  unit/integration тестах.

## Вопрос

Как поступить с S4-REVIEW при исчерпанном бюджете baseline (остаток ≈0.3M
из 10M)?

## Варианты

- **A. Зафиксировать S4-REVIEW как BLOCKED (без live L3)** — не расходовать
  токены сверх предохранителя; оформить отчёт-заглушку
  `benchmarks/reviews/stage-4/REPORT.md`, статус и снять указатель, по
  аналогии с S3-REVIEW. Stage 4 не считается принятым по L3.
- **B. Выделить дополнительный live-бюджет** на N=3 candidate-прогона
  (~10M+ токенов) и разрешить доработку раннера для сохранения trace-файлов;
  после этого выполнить L3 и записать `benchmarks/reviews/stage-4/REPORT.md`.
- **C. Ограниченный L3-прогон** (например, только small/medium или N<3) с
  явным отказом от полного Stage Review — не соответствует `ACCEPTANCE.md`
  (N=3, все задачи, медиана) и может использоваться только как
  информационный, не как приёмка этапа.

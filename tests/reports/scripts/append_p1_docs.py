import sys
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\TypescriptProjects\DeepForge"

status = """

## Stage 5 fix — P1 measurement and harness (2026-12-17)

Ветка `fix/s5-measurement-and-harness`. PR в `main` (`--no-ff`).

### Что сделано
- `src/benchmark/runner.ts`: фиксированный workspace для external-задач из
  `BENCH_WS_<TASKID>`; перед прогоном `git checkout <pinnedSHA>`,
  `git checkout -- .`, `git clean -fdx`; после прогона каталог не удаляется
  (сброс git в `scripts/benchmark.ts`). Без переменной — temp-каталог.
- Проброс окружения сборки (`CARGO_TARGET_DIR`, `BENCH_*`, ...) из `.env`
  (`dotenv/config` в `scripts/benchmark.ts`) в дочерний процесс агента и в
  acceptance-checks (`runShell`/`runAcceptanceCheck` принимают env).
- `src/benchmark/acceptance.ts`: шумовая полоса по всем дельта-таргетам
  (дельта внутри шума не FAIL; явный `beyond noise` сохраняет строгую
  семантику), `noise = max−min` по baseline-прогонам, категория
  `observational` не влияет на verdict.
- `src/benchmark/metrics.ts`: новая формула `noProgressTokenShare` (доля
  prompt-токенов ходов без нового элемента TaskState: inspectedFile с
  изменившимся hash, verifiedFact, смена статуса плана, изменение testResult,
  изменение diff) и новая формула `falseInterventions` (прогресс в окне
  `[t−w, t]` или `[t, t+w]`, `w = maxStepsWithoutProgress`).
- `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED` (дефолт `true`): observe-only режим
  детектора без вмешательства контроллера; `--controller on|off` в benchmark CLI.
- `benchmarks/gates.json`: плейсхолдеры заменены числовыми выражениями,
  `noProgressTokenShareDelta` переведена в `observational`; N
  `baselineRunsPerTask=3`, `candidateRunsPerTask=5`, `runsPerTask=5`.
- `docs/DECISIONS.md`: ADR-013 подтверждён на месте, добавлен ADR-014.

### Тестирование
- `npm test` → 284/284 pass (новые: fixed workspace ×3, build env child+checks,
  delta inside noise is not a FAIL, observe-only, falseIntervention far from
  progress; обновлены ADR-013 metric test и config env test).
- `npm run typecheck` → зелёный; `npm run build` → зелёный.
- Офлайн-пересчёт `noProgressTokenShare` по сохранённым артефактам baseline:
  mean run-1 0.4632, run-2 0.4876 (старая формула: 0.6161 / 0.5702); пол
  объясняется прежним учётом prompt+completion и узким набором сигналов.

### Live-прогон
Не выполнялся: P1 — 0 токенов.

### Открытые вопросы / блокеры
Нет.

### Следующий шаг
P2 — офлайн-диагностика сохранённых трейсов (`docs/s5-diagnosis`).
"""

coverage = """

## Stage 5 fix P1 (2026-12-17)
- `tests/benchmark.test.ts`: `uses fixed workspace when env provided`,
  `resets fixed workspace between runs`, `falls back to temp when env absent`,
  `passes build env to child and checks`, `intervention far from any progress is not false`;
  обновлён `computes ADR-013 progress share and false interventions from artifacts`
  под ADR-014 (prompt-токены, TaskState-дельта, окно ложной интервенции).
- `tests/acceptance.test.ts`: `delta inside noise band is not a FAIL`.
- `tests/controller.test.ts`: `observe-only detects but does not intervene`.
- `tests/progress-tracker.test.ts`: env `DEEPFORGE_PROGRESS_CONTROLLER_ENABLED`.
"""

for rel, text in [("docs/IMPLEMENTATION_STATUS.md", status), ("docs/TEST_COVERAGE_MAP.md", coverage)]:
    p = root + "\\" + rel.replace("/", "\\")
    with open(p, "ab") as f:
        f.write(text.encode("utf-8"))
print("appended")

# DeepForge — регламент работы агента

## Окружение

| Компонент | Где / как |
|---|---|
| Рабочая копия (правки, коммиты, push) | Windows, локальный клон репозитория; remote `origin` = `git@github.com:LearnJava/DeepForge.git` |
| Default branch | `main`; прямые коммиты в `main` запрещены |
| Среда выполнения | Windows 10, PowerShell / Git Bash; Node.js >= 20 (проверено на v26.13.0), npm |
| Зависимости | runtime: только `dotenv`, `zod`; dev: `tsx`, `typescript`, `@types/node`. ESLint/Prettier/Vitest отсутствуют |
| Секреты | `.env` в корне (не коммитить): `DEEPSEEK_API_KEY`, `DEEPSEEK_MODEL` |
| Live-стенд / WSL | отсутствуют: DeepForge — локальный TypeScript CLI, live-проверки идут из этого же клона |
| Документация | `README.md`, `docs/SPECIFICATION.md`, `docs/IMPLEMENTATION_PLAN.md`, `docs/ACCEPTANCE.md`, `docs/DECISIONS.md`, `docs/PROCESS_CONTROL.md`, `docs/IMPLEMENTATION_STATUS.md`, `docs/TEST_COVERAGE_MAP.md` |

Актуальные состояние и счётчик тестов — в `docs/IMPLEMENTATION_STATUS.md`
(на 16.12.2026: 100 тестов, harness 0.3.x, baseline 0.4 — partial).
Единый источник плана — `docs/IMPLEMENTATION_PLAN.md`.

## Факты репозитория (не оспаривать)

- Тесты: `node:test`, запуск `npm test` (`tsx --test tests/`). Не Vitest.
  Импорт: `import { test } from "node:test"; import assert from "node:assert/strict"`.
- Гейт PR: `npm test && npm run typecheck && npm run build`.
- ESM: импорты с расширением `.js` (`from "../types.js"`).
- Именование файлов: kebab-case (`session-store.ts`, `command-tools.ts`).
- Сессии: плоский layout `.deepforge/sessions/<id>.jsonl`, `<id>.lock`,
  `<id>.state.json`; process-per-session; без подкаталога на сессию.
- Budget: `{ maxCostUsd?, maxTotalTokens?, maxRequests? }` в `src/types.ts`;
  поля не переименовывать. Unknown cost/usage = `null`, никогда 0 (ADR-008).
- ADR: `docs/DECISIONS.md`, нумерация ADR-001…012; новые решения — следующим
  номером, до изменения порогов/архитектуры.
- Числовые пороги приёмки — только в `benchmarks/gates.json`; менять только
  через ADR и только ДО прогонов.
- Known issues и текущие блокеры — в `docs/IMPLEMENTATION_STATUS.md`.

## Команды

| Задача | Команда |
|---|---|
| Запуск CLI | `npm run dev -- <args>` или `npm start` (после build) |
| Тесты | `npm test` |
| Типы | `npm run typecheck` |
| Сборка | `npm run build` |
| Live-бенчмарк | `npm run benchmark -- --tasks <id> --tag <label>` / `--all` |

Live-бенчмарк требует `DEEPSEEK_API_KEY` в `.env`; в CI не запускается.
Скрипт `scripts/acceptance.ts` появится в фазе 0.5 — не ссылаться на него
как на существующий.

## Git-цикл

1. `git status` / `git log` — чистое дерево, актуальный `main`.
2. Ветка от `main`: `feat/stageN-<slug>`, `fix/<slug>`, `docs/<slug>`.
3. Реализация + тесты. Коммиты на русском, в стиле истории репозитория.
4. Проверки (ниже) — зелёные.
5. PR в `main`, merge `--no-ff` (merge-коммит), push ветки и `main`.
6. Обновить `docs/IMPLEMENTATION_STATUS.md`; для baseline/stage review —
   `benchmarks/baselines/<tag>/REPORT.md` или `benchmarks/reviews/...`.

## Проверки перед merge

- `npm test` — все тесты зелёные, без удаления/ослабления тестов.
- `npm run typecheck` — зелёный.
- `npm run build` — зелёный.
- Долгие выводы — в лог-файл (`.log` игнорируется), в чат/отчёт только сводка.
- Не добавлять зависимости ради обхода задачи; не оставлять `// TODO` и
  мёртвый код в изменённых файлах.
- Live-прогоны — только вручную и с соблюдением бюджета (см. ниже).
- Перед коммитом артефактов бенчмарка — secret-scan по `DEEPSEEK_API_KEY`
  и `sk-[a-zA-Z0-9]{20,}`; совпадение → STOP, не коммитить.
- Для baseline-задач — identity-check: агентский код (`src/runtime`,
  `src/tools`, `src/config.ts`, `src/provider`, `src/storage`, `src/usage`,
  `src/cli.ts`, `src/sdk.ts`, `src/types.ts`) не меняется относительно
  зафиксированной базы; раннер/`gates.json`/task JSON — только в scope пункта.

## Работа по плану `docs/IMPLEMENTATION_PLAN.md`

### Единица работы

Один пункт плана (`0.4`, `3.1`, …) = одна ветка = один PR = один цикл
«код → тесты → проверки → коммит → PR/merge → статус». Соседние пункты не
делать; перенос/объединение подпунктов — только если они не компилируются
по отдельности, с пометкой в статусе/отчёте.

### Правило эскалации

Если спецификация пункта неоднозначна, неполна или требование невозможно
выполнить без нарушения запретов — STOP. Создать `docs/questions/<item-id>.md`
с точным вопросом, вариантами и уже проверенными фактами. Не угадывать, не
«улучшать», не продолжать. Харнесс/агентский код не чинить вне отдельного
пункта на фикс.

### Definition of Done (каждый пункт)

- Реализовано строго по интерфейсу/алгоритму пункта; механизм достижим из
  реального `Agent.run()`, не мёртвый код.
- Старые + новые тесты зелёные (`npm test`), typecheck + build зелёные.
- Интеграционный probe на `Agent.run()`, если затронут цикл.
- Trace-события пункта эмитятся (проверено тестом), если этап их вводит.
- `docs/IMPLEMENTATION_STATUS.md` обновлён; `docs/TEST_COVERAGE_MAP.md` —
  при изменении набора тестов.
- Нет регрессии на Small-задачах бенчмарка; нет новых зависимостей; нет
  `// TODO` в изменённых файлах.

### Протокол приёмки

Полный протокол — `docs/ACCEPTANCE.md`, пороги — `benchmarks/gates.json`.
- L1 unit → L2 интеграция (mock provider, каждый PR) → L3 live-бенчмарк +
  trace-атрибуция (Stage Review). L3 не запускается при красном L2.
- Stage Review: N=3, медиана, двойной baseline (шумовая полоса), вето на
  задачу, ablation-атрибуция, wiring-гейт, стоп-правило 3 итераций.
- Самоотчёт агента не доказательство: доказательство — acceptance-скрипт,
  трейсы, реальные патчи/транскрипты/event-log'и.
- Probe этапа остаётся в CI последующих этапов; сломал раннюю гарантию — не
  принят.

## Live-бенчмарк и baseline

- Live-прогоны не мокать. Не подгонять метрики и не повторять прогоны
  выборочно «до лучшего».
- Сырые артефакты неприкосновенны после прогона: `*.transcript.jsonl`,
  `*.bench-events.jsonl`; правки метрик — пересчётом из сохранённых
  артефактов без перезапуска агентов.
- Патч агента (`*.patch`) — обязательный артефакт для каждой задачи;
  транскрипты — для `hard-ext-01`, `hard-lumen-01`, `hard-resume-01`.
- Лимиты baseline: `maxTokens` в task JSON (small 200000 / medium 500000 /
  hard 2000000); потолок запросов = `DEEPFORGE_MAX_TURNS` (12/20/40), пока
  нет канала `maxRequests`. Пре-регистрированный предохранитель суммарного
  расхода baseline — не более 10M токенов; перед новым прогоном считать
  остаток и при остатке ниже порога плана — STOP/эскалация.
- `costUsd: null` при отсутствии прайс-листа — ожидаемо (ADR-008); правило
  tokens-only и формула стоимости фиксируются в REPORT.md.
- В REPORT.md отражать фактические цифры, шумовую полосу `|run1−run2|`,
  инциденты/перезапуски, ограничения (временной разрыв, недетерминизм,
  pre-existing красные guard'ы) и blocked-список. Не приукрашивать.

## Отчётность

Отдельной папки `docs/plans/reports/` в DeepForge нет — не выдумывать.
Отчётность ведётся в существующих документах:
- статус пунктов/этапов — `docs/IMPLEMENTATION_STATUS.md`;
- покрытие тестов — `docs/TEST_COVERAGE_MAP.md`;
- открытые вопросы и блокеры — `docs/questions/<item-id>.md`;
- live-baseline / stage review — `benchmarks/baselines/<tag>/REPORT.md`
  (`benchmarks/reviews/stage-N/REPORT.md` для Stage Review);
- итог исполнителя в ответе: ссылка на PR, что сделано, результаты проверок,
  отклонения/блокеры, следующий шаг.

Формат отчёта по пункту (в статусе/итоговом ответе):

```markdown
## Что сделано
## Тестирование        # команды и результат (npm test / typecheck / build)
## Live-прогон         # если применимо: тег, токены, результат; иначе «не выполнялся: причина»
## Открытые вопросы / блокеры
## Следующий шаг
```

## Границы и запреты

- Не выходить за рамки пункта; отступление от плана — только через
  `docs/questions/<item-id>.md` или явное решение владельца.
- Не переписывать Stage 0–2; не подключать multi-agent и AgentForge
  (`spawnDeepforge()` остаётся generic-контрактом SDK).
- Долговременная память и проектный кэш — не раньше Stage 7; LSP — не раньше
  Stage 6, только read-only.
- Не ломать интерфейсы tools; не удалять JSONL-транскрипт; `completed` без
  evidence невозможен (гейт Stage 4); неизвестные cost/usage — не 0;
  неидемпотентные вызовы не авто-повторяются при resume.
- API pairing: tool-сообщение только в ответ на `tool_call`; feedback
  верификатора/детектора — user-сообщение.
- Не менять пороги приёмки, промпты/пины/checks задач и `gates.json` вне
  явного scope; не ослаблять тесты ради зелёного прогона.
- Не пушить ничего, кроме ветки пункта и `main` после merge; никаких
  force-push/reset чужих веток без команды.

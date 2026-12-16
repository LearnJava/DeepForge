# DeepForge — Stage 6 tasks (Project & Tool Intelligence)

> Очередь задач: `STATUS-P1.md` (сессия S2). Источник: `docs/IMPLEMENTATION_PLAN.md`, раздел 10.
> Порядок фиксирован: 6.1 → 6.2 → 6.3 → 6.4 → 6.5 → S6-REVIEW. Порядок — Rust first (Hard — Lumen).

Общие правила для каждой задачи блока (регламент — `AGENTS.md`):
- Ветка от `main` (имя указано в задаче), коммиты на русском, PR в `main`, merge `--no-ff`, push ветки и `main`.
- Гейт: `npm test && npm run typecheck && npm run build` — зелёный; старые тесты не удалять и не ослаблять.
- Тесты — `node:test` (`tsx --test tests/`), импорты с `.js`, файлы kebab-case. Новые зависимости не добавлять, `// TODO` не оставлять.
- Реализовать строго интерфейс/алгоритм задачи; механизм достижим из реального `Agent.run()`, не мёртвый код.
- Обновить `docs/IMPLEMENTATION_STATUS.md` и `docs/TEST_COVERAGE_MAP.md`.
- Если спецификация неоднозначна или требование невыполнимо — STOP, создать `docs/questions/<item-id>.md`, не угадывать.
- Trace-события — формат `{ ts, sessionId, type, payload }` (Приложение C плана); эмитить через observability из 3.1.

---

## 6.1: Symbol Index

**Depends on:** 5.3
**Ветка:** `feat/stage6-symbols`
**Files:** `src/intelligence/symbols.ts`.
**What to do:**
- Алгоритм: regex/tree-sitter fallback. Kinds: Rust `struct/trait/impl/fn/mod/enum`, TS `function/class/interface/type/variable/enum`. Tree-sitter — опционально, через ADR (не добавлять молча).
- Интерфейс: `SymbolEntry { name, kind, file, line, exported, dependencies: string[], usedBy: string[] }`; `SymbolIndex { build, find, getDependencies, getDependents }`.
- Тесты `tests/symbols.test.ts`: `it("indexes rust struct/trait/impl")`, `it("indexes ts function/class")`, `it("find by name")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 6.2: Dependency Graph

**Depends on:** 6.1
**Ветка:** `feat/stage6-deps`
**Files:** `src/intelligence/deps.ts`.
**What to do:**
- Алгоритм: импорты/модули/use; транзитивный impact; связь с RepoMap.
- Тесты `tests/deps.test.ts`: `it("direct imports")`, `it("transitive dependents")`, `it("impact report")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 6.3: Test-to-Source Map

**Depends on:** 6.2
**Ветка:** `feat/stage6-test-map`
**Files:** `src/intelligence/test-map.ts`.
**What to do:**
- Алгоритм: имена/импорты/покрытие если есть; `cargo -p` маппинг для Lumen.
- Тесты `tests/test-map.test.ts`: `it("maps test to source")`, `it("cargo -p mapping")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 6.4: Rust Analyzer / LSP (опциональный провайдер)

**Depends on:** 6.3
**Ветка:** `feat/stage6-lsp`
**Files:** `src/intelligence/lsp.ts`, `src/config.ts`.
**What to do:**
- Алгоритм: только read-only — `definition`/`references`/`hover`/`diagnostics`/`documentSymbol`. Никакого `renameSymbol`/`WorkspaceEdit`. Недоступен → fallback на Symbol Index, не падение. Один сервер на workspace. Rust first, TS later.
- Конфиг: `DEEPFORGE_INTELLIGENCE_LSP_ENABLED` (false по умолчанию), `DEEPFORGE_INTELLIGENCE_ENABLED` (true).
- Тесты `tests/lsp.test.ts`: `it("fallback when unavailable")`, `it("read-only methods only")`, `it("no workspace edit")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## 6.5: Tool Selector + Re-read Check

**Depends on:** 6.4
**Ветка:** `feat/stage6-tool-selector`
**Files:** `src/intelligence/tool-selector.ts`.
**What to do:**
- Алгоритм: перед чтением — кэш 3.7 + Symbol Index: полный файл vs саммари vs символ; узкий достаточный инструмент; side-effects никогда не авто-повторяются.
- Тесты `tests/tool-selector.test.ts`: `it("shouldReread blocks unchanged")`, `it("selects narrowest sufficient")`, `it("uses symbol over full file when possible")`.
**Done when:** гейт зелёный; все перечисленные тесты проходят; отчёт по пункту в статусе.

## S6-REVIEW: Stage 6 Review (гейты)

**Depends on:** 6.5
**Ветка:** `docs/stage6-review`
**Files:** `benchmarks/reviews/stage-6/REPORT.md`, `docs/IMPLEMENTATION_STATUS.md`.
**What to do:** по протоколу приёмки (`docs/ACCEPTANCE.md`, пороги `benchmarks/gates.json`):
- Probe: LSP недоступен → fallback без падения; правка файла → индекс/кэш инвалидирован; `shouldReread` блокирует повторное чтение в трейсе.
- Target: tool calls до подтверждённой первопричины ↓ на Hard (разметка из TaskState, не из текста модели); filesRead ↓.
- Guard: success на Hard не ↓; время построения индекса на Lumen ≤ бюджета; токены не ↑.
- Артефакт: `benchmarks/reviews/stage-6/REPORT.md`, PR `--no-ff`. L3 не запускать при красном L2; лимиты и secret-scan — по `AGENTS.md`.
**Done when:** отчёт записан с фактическими цифрами и шумовой полосой; все probe зелёные; PR слит в `main`; статус обновлён.

# DeepForge — Roadmap (обзор)
Единственный источник последовательности: docs/IMPLEMENTATION_PLAN.md.
Этот файл — краткая карта, не отдельная дорожная карта.

## Готово
- Stage 0–1: фундамент, single-agent runtime (61 тест)
- Stage 2: process-per-session, сессии/lock/resume/SDK (67 тестов) — тег v0.2.0-stage2

## Впереди (порядок фиксирован)
- Фаза 0: baseline, документация, benchmark harness, acceptance
- Stage 3: Context & Task State Engine — непрерывность
- Stage 4: Quality & Completion Engine — доказуемость
- Stage 5: Progress Control & Recovery — прогресс
- Stage 6: Project & Tool Intelligence — понимание проекта
- Stage 7: Memory, Cache & Cost Optimization — экономика
- Фаза F: финальный бенчмарк, релиз v0.3.0

## Вне текущей дорожной карты
- Multi-agent — deferred (ADR-007)
- AgentForge — не подключать (ADR-007); spawnDeepforge() SDK остаётся generic-контрактом
- Ранний кэш/LSP — не раньше своих этапов (ADR-012)

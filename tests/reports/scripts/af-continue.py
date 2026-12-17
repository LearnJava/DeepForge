#!/usr/bin/env python3
"""Продолжение заблокированной задачи + эпики по находкам Nextera для TeamLead."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
SERVER = "http://127.0.0.1:8080"
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
IDS = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))
PROJ = IDS["project_id"]
DEV_AGENT = "8f687e50-cb95-4874-b567-9f3d734c9b2e"
TASK1 = "1281978f-7420-4b54-9331-d737fc284413"
SESSION1 = "e89d2cc1-6fa4-4d3c-a45c-be22206b85b1"
APPROVAL = "2e8a6795-05c5-411a-9d30-dd58d87c7dfc"
REPO = {"repo": "/root/repos/agentforge.git", "branch": "main"}
SRC = "/mnt/d/Temp/opencode/nextera-scout/nextera-scout"

def api(method, path, body=None):
    req = urllib.request.Request(SERVER + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:300]}")
        raise

print("== continue task 1 ==")
api("PATCH", f"/api/v1/agents/{DEV_AGENT}", {"capabilities": {"budget": {"token_limit": 3000000, "cost_limit": 0}}})
print("developer profile budget -> 3M")
api("PUT", f"/api/v1/tasks/{TASK1}/budget", {"token_limit": 3000000, "cost_limit": 0})
print("task budget -> 3M")
api("POST", f"/api/v1/approvals/{APPROVAL}/decide",
    {"decision": "approved", "note": "Бюджет поднят до 3 млн токенов. Продолжай с того же места: тесты, коммит, сдача результата."})
print("approval approved")
api("POST", f"/api/v1/sessions/{SESSION1}/resume")
print("session resume sent")

EPICS = [
("Надёжность сессий и оркестрации (практики Nextera)", f"""Перенять механики надёжности из исследований Nextera в Go-код AgentForge. Источники (читать выборочно, grep + фрагменты): {SRC}/outline/Архитектура платформы/ (файл «Расхождение сессий агента… (EPIC #904)», «20. Heartbeat ticks…», «Registry MCP… Gate1_Gate2 инцидента #91»), {SRC}/outline/Nextera Release Notes/ (Release 2026-11-24-V9, раздел доставки сообщений), {SRC}/01_как_пользоваться_порталом.md (пульс эпика).

Четыре механики (каждая — отдельная история):
1. Детект расхождения якоря сессии CLI: агент реально работает в другом jsonl/сессии, чем зарегистрированный якорь (после /clear или дрейфа) — память и учёт токенов уходят мимо. Проверка на СОСТОЯНИИ сессии (не на событии), принцип absence≠guilt (нет данных — не виновен), авто-стоп при подтверждённом расхождении, осознанные выходы оператора (новая сессия / вернуть якорь / аварийное завершение). Ложится на worker/agentmanager (internal/agentmanager, adapters/claudecode).
2. Пульс эпика и надзор тимлида: периодический тик по эпику (on/paused/off, интервал параметром), «что сдвинулось / что встало / кому чего не хватает», порог «застряла» = 3×интервал (печатать числом), нудж зависших через resume/continue (не голый рестарт), бизнес-статус владельцу, авто-пауза эпика, упёршегося в чужое решение, с объявлением «чего ждём и от кого». Поверх существующего оркестратора и schedules, не вместо них.
3. Гарантии доставки сообщений: точный исход каждого входящего (доставлено/отброшено/не подтверждено), watchdog неподтверждённых, связывание поздних ответов, код причины сбоя пробуждения, эскалация недоставленного ответа TL→владельцу. internal/messages + оркестратор.
4. Drift-guard MCP-конфига сессии: expected (platform∪role) vs фактический .mcp.json/config.toml; missing → сессия не healthy + авто-repair (fail-loud), не молчаливый пропуск. internal/sessionenv.

Ограничения: адаптировать под нашу архитектуру (Go+PG, worktree на задачу, Platform MCP, шлюз), НЕ переносить чужую инфраструктуру (tmux/Zulip/Outline/SQLite). Каждая механика — с тестами (контрактные/интеграционные по образцу существующих); make test lint зелёные. Дизайн Nextera — ориентир, не проверенный код: сверять с нашей архитектурой, решения фиксировать в контрактах задач.
DoD: механика реализована, тесты покрывают основной сценарий и отказ, make test lint зелёные, диф минимальный.""") ,
("Эксплуатация пула и шлюза на живых ключах + операционные правки", f"""Довести эксплуатацию шлюза/пула до реальных ключей и закрыть операционные находки dev-стенда. Источники: {SRC}/outline/Архитектура платформы/Инвентарь функциональности платформы Nextera.md (§1 пул кредов #8–13, §7 метрики), {SRC}/api/ (credentials quota/check/poller). Контекст: подписка qwen.ai подключена (провайдер qwen-subscription, модели qwen4-max/qwen3.8-max/qwen3.8-flash), пул принят на заглушке — реальные отказы ещё не наблюдались.

Направления (каждое — отдельная история или задача):
1. Пул на реальных отказах (research + code): наблюдать реальные ответы подписки (429/402/исчерпание окна), зафиксировать структурные quota_denial_rules по НАБЛЮДЁННЫМ ответам (не угадывать); проверить least-busy выбор и остывание; credchecker — проверка аккаунта живым прогоном. Признаки исчерпания записывать только по факту (правило ADMIN_GUIDE).
2. Бюджеты шаблонов по данным живого прогона (research): разработчик исчерпал 1 млн токенов за ~30 ходов на docs-задаче (каждый ход Claude Code несёт ~27 тыс. системного промпта). Собрать статистику расхода сессий (GET /api/v1/usage, события BUDGET_EXCEEDED), предложить новые пределы профилей и бюджетов задач; решение оформить как миграцию или обоснованный отказ.
3. make infra-up падает на MinIO (ops): образ quay.io/minio/minio требует авторизацию, на Docker Hub удалён; серверу MinIO не нужен (docs/DEPLOY.md). Починить: compose-профиль для MinIO (опциональный сервис) или эквивалент, чтобы make infra-up поднимал postgres без падения; документацию DEV_SETUP/DEPLOY согласовать.
4. Документация обязательной среды (docs): runtime_id теперь обязателен при создании агента и не сбрасывается в null (код уже изменён оператором). Обновить USER_GUIDE (форма агента), DEV_SETUP (CLI agent create --runtime), при необходимости ARCHITECTURE; проверить, что примеры в доках создают агентов со средой.

Ограничения: Go-код с тестами; make test lint зелёные; не ломать документированный поток make; признаки исчерпания и цены — только по наблюдаемым фактам.
DoD: по каждому направлению — результат с доказательством (тесты/наблюдённый ответ/прогон команды), make test lint зелёные.""") ,
]

print("== new epics ==")
epics = api("GET", f"/api/v1/projects/{PROJ}/tasks?kind=epic")
elist = epics.get("items", epics if isinstance(epics, list) else [])
out = {}
for title, goal in EPICS:
    e = next((x for x in elist if x.get("title") == title), None)
    if not e:
        e = api("POST", f"/api/v1/projects/{PROJ}/epics", {"title": title, "goal": goal, "workspace": REPO})
    print("epic:", e["id"], e.get("status"), title[:50])
    out[title] = e["id"]
json.dump(out, open("/root/agentforge-dev/nextera-epics.json", "w", encoding="utf-8"), ensure_ascii=False)
print("CONTINUE_AND_EPICS_OK")

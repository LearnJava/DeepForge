#!/usr/bin/env python3
"""Операторский фикс: протухшая эскалация, бюджет TL, повторы задач 1/2, задача на дисциплину сдачи."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
IDS = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))
PROJ = IDS["project_id"]
TL_AGENT = "41558129-14c9-4a43-94e6-033ac3ba2230"
TL_SESSION = "fd976b54-05c8-458e-b957-a91a1b45fc61"
TASK1 = "1281978f-7420-4b54-9331-d737fc284413"
TASK2 = "73c2ec77-8a5e-491e-ae74-a92d9c3b193f"

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:250]}")
        return None

print("== stale approval ==")
api("POST", "/api/v1/approvals/701f3be8-2091-4834-8adc-d16c75ddf0ce/decide",
    {"decision": "rejected", "note": "Протухшая эскалация: бюджет уже поднят, сессия завершена."})

print("== teamlead budget 4M ==")
api("PATCH", f"/api/v1/agents/{TL_AGENT}", {"capabilities": {"budget": {"token_limit": 4000000, "cost_limit": 0}}})
aps = api("GET", f"/api/v1/projects/{PROJ}/approvals?limit=50") or {}
for x in aps.get("items", []):
    if x.get("decision") == "pending" and x.get("agent_id") == TL_AGENT:
        api("POST", f"/api/v1/approvals/{x['id']}/decide",
            {"decision": "approved", "note": "Бюджет тимлида поднят до 4 млн. Продолжай декомпозицию эпика."})
        print("TL approval approved:", x["id"])
api("POST", f"/api/v1/sessions/{TL_SESSION}/resume")
print("TL resume sent")

print("== retry tasks 1/2 ==")
for tid in (TASK1, TASK2):
    api("PATCH", f"/api/v1/tasks/{tid}/status", {"status": "failed"})
    print("failed ->", tid[:8])

print("== task: delivery discipline ==")
stories = api("GET", f"/api/v1/projects/{PROJ}/tasks?kind=story") or {}
story = next((s for s in stories.get("items", []) if s.get("title", "").startswith("Канон разработчика")), None)
if story:
    t = api("POST", f"/api/v1/stories/{story['id']}/tasks", {
        "title": "Дисциплина сдачи результата: синхронная проверка, ход не завершать до result",
        "task_type": "docs",
        "goal": "Наблюдение живого прогона 14.12.2026: две сессии разработчика (qwen3.8-max) завершили ход, "
                "запустив команду проверки make test lint «фоном» (run_in_background). Ход с пустой очередью "
                "терминальный: CLI вышел, сессия закрылась (completed), правки остались в worktree незакоммиченные, "
                "result не сдан, задача зависла in_progress. Цель: skills/roles/developer.md и "
                "skills/library/developer-delivery/SKILL.md — добавить правила: (1) команду проверки из контракта "
                "выполнять СИНХРОННО и дожидаться вывода, не запускать фоном; (2) не завершать ход до сдачи "
                "результата: тесты зелёные → git add/commit → push ветки задачи → message_send result; "
                "(3) если проверка упала — чинить и повторять в том же ходу, не сдавать и не бросать; "
                "(4) длинные команды — это нормально: ход ждёт, контекст не тратится на ожидание. "
                "Существующие правила не удалять и не ослаблять; стиль — как в файле. DoD: make test lint зелёные.",
    })
    if t:
        print("task created:", t["id"])
print("FIX_OK")

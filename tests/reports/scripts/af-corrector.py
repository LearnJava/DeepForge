#!/usr/bin/env python3
"""Корректор повторов: новой сессии задач 1/2 отправляет операторскую коррекцию один раз."""
import json, sys, time, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
TASKS = {"1281978f-7420-4b54-9331-d737fc284413", "73c2ec77-8a5e-491e-ae74-a92d9c3b193f",
         "73b2ba12-8639-4477-9b63-b86fdebbe6c5", "733bb804-db61-4341-be95-3a742e788e86"}
KNOWN = {"e89d2cc1-6fa4-4d3c-a45c-be22206b85b1", "db746a7d-a836-4d2a-99b1-3a8a5ea76fee",
         "3f508b73-f82b-4f20-902b-e26e0ff15f67"}
TEXT = ("Операторская коррекция: (1) Перед проверкой влей свежий main: git fetch origin && "
        "git merge origin/main — там исправлен средовой тест sandbox (/proc/self/environ) и "
        "обязательная среда агента. (2) Предыдущие сессии завершались БЕЗ сдачи результата: "
        "команда проверки запускалась фоном, ход заканчивался, CLI выходил. Команду проверки "
        "из контракта выполняй СИНХРОННО и дождись вывода. (3) После зелёных тестов: "
        "git add/commit, push ветки задачи и message_send result. НЕ завершай ход до сдачи результата.")

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:150]}", flush=True)
        return None
    except (urllib.error.URLError, OSError) as e:
        print("server unreachable, retry:", repr(e)[:100], flush=True)
        return None

deadline = time.time() + 45 * 60
sent = set()
DEV_AGENT = "8f687e50-cb95-4874-b567-9f3d734c9b2e"
while time.time() < deadline:
    sessions = api("GET", f"/api/v1/agents/{DEV_AGENT}/sessions") or {}
    for s in sessions.get("items", []):
        if s.get("task_id") not in TASKS or s["id"] in KNOWN or s["id"] in sent:
            continue
        if (s.get("status") or s.get("state")) in ("running", "starting"):
            r = api("POST", f"/api/v1/sessions/{s['id']}/messages", {"text": TEXT})
            if r is not None:
                sent.add(s["id"])
                print("correction sent to", s["id"][:8], "task", str(s.get("task_id"))[:8], flush=True)
    time.sleep(15)
print("CORRECTOR_DONE", flush=True)

#!/usr/bin/env python3
"""Задача: изображение в tool_result при трансляции в Chat ломает resume QA-сессии."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
EPIC3 = "d9f59cc5-880c-4a0a-8f9c-f83d399bca88"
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
stories = api("GET", f"/api/v1/projects/{PROJ}/tasks?kind=story&limit=100") or {}
story = next((s for s in stories.get("items", []) if s.get("parent_task_id") == EPIC3
              and "изображен" in s.get("title", "").lower()), None)
if not story:
    story = api("POST", f"/api/v1/epics/{EPIC3}/stories", {
        "title": "QA-браузер и chat-провайдеры: изображения в результатах инструментов",
        "goal": "Сессии QA с браузером не должны ломаться при возобновлении на провайдере только с Chat Completions."})
if story:
    t = api("POST", f"/api/v1/stories/{story['id']}/tasks", {
        "title": "Изображение в tool_result:resume QA-сессии падает 400 при трансляции в Chat",
        "task_type": "code",
        "goal": "Наблюдение 14.12.2026 19:51: QA-сессия dc8368a0 (браузер, скриншоты) при возобновлении получила "
                "«API Error: 400 messages[99].content[0].tool_result.content[0]: изображение в результате инструмента: "
                "Chat его не принимает» — история хода содержит скриншот в tool_result, трансляция Anthropic→Chat "
                "отклоняет картинку в результате инструмента (документированный отказ MODEL_GATEWAY). Оркестратор "
                "вышел новой сессией, но контекст проверки потерян. Цель: выбрать и реализовать решение: "
                "(а) поддержка изображений в tool_result при трансляции в Chat (vision content в messages), если "
                "провайдер принимает; либо (б) замена изображения текстовым описанием/вырезка при кодировании истории "
                "с WARNING и записью в учёт (не 400 на resume); либо (в) правило в skills/roles/qa.md и "
                "library/qa-acceptance: не оставлять скриншоты в истории хода при chat-провайдере. Решение обосновать "
                "в контракте, покрыть тестом (resume с изображением в tool_result не падает). DoD: make test lint зелёные."})
    if t:
        print("task created:", t["id"])
print("QA_IMAGE_TASK_OK")

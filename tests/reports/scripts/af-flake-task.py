#!/usr/bin/env python3
"""Задача по находке: TestMemoryLimitLive флейкает под нагрузкой."""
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
              and "песочниц" in s.get("title", "").lower()), None)
if not story:
    story = api("POST", f"/api/v1/epics/{EPIC3}/stories", {
        "title": "Надёжность живых проб песочницы под нагрузкой",
        "goal": "Живые тесты internal/sandbox не должны падать из-за нагрузки хоста: ожидания с гарантированным исходом вместо реальных таймаутов (правило docs/DEV_SETUP.md «Тесты под нагрузкой общего хоста»)."})
if story:
    t = api("POST", f"/api/v1/stories/{story['id']}/tasks", {
        "title": "TestMemoryLimitLive: ожидание OOM с гарантированным исходом вместо реального таймаута",
        "task_type": "code",
        "goal": "Наблюдение 14.12.2026: прогон make test lint в worktree задачи MinIO (параллельно шла сессия разработчика) — "
                "TestMemoryLimitLive упал за 5.11с (таймаут cgroupWait ожидания OOMKilled); изолированный повтор прошёл за 0.18с. "
                "Это флейк под нагрузкой, запрещённый правилом docs/DEV_SETUP.md: ожидания по time.Sleep/таймерам под нагрузкой флейкают. "
                "Цель: internal/sandbox/sandbox_live_test.go — сделать ожидание OOM детерминированным: опрос состояния с щедрым "
                "верхним пределом и явным исходом (процесс убит — сигнал уже произошёл, ждать осталось только запись memory.events), "
                "либо управляемые часы по образцу hosts.Config.Timers. Не ослаблять проверку: SIGKILL + OOMKilled + пустой scope обязательны. "
                "DoD: make test lint зелёные; тест проходит при параллельной нагрузке (проверить одновременным прогоном с другой сессией/нагрузкой)."})
    if t:
        print("task created:", t["id"])
print("FLAKE_TASK_OK")

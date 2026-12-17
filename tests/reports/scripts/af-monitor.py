#!/usr/bin/env python3
"""Мониторинг живого прогона: события оркестратора/сессий проекта agentforge."""
import json, sys, time, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
SERVER = "http://127.0.0.1:8080"
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]

def api(path):
    req = urllib.request.Request(SERVER + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")

after = 0
seen_sessions = {}
deadline = time.time() + 15 * 60
while time.time() < deadline:
    try:
        d = api(f"/api/v1/events?after={after}&limit=100")
        items = d.get("items", d if isinstance(d, list) else [])
        for e in items:
            after = max(after, e.get("id", 0))
            if e.get("project_id") not in (PROJ, None):
                continue
            t = e.get("type", "")
            p = e.get("payload", {}) or {}
            brief = {k: p[k] for k in ("title", "status", "reason", "agent_id", "session_id", "task_id", "runtime", "model", "error", "code") if k in p}
            print(f"[{e.get('created_at','')[:19]}] {t} {json.dumps(brief, ensure_ascii=False)[:220]}", flush=True)
        s = api(f"/api/v1/agents/{json.load(open('/root/agentforge-dev/agentforge-project.json', encoding='utf-8'))['epic_id']}/sessions") if False else None
    except urllib.error.HTTPError as e:
        print("events HTTP", e.code, e.read().decode()[:150], flush=True)
    except Exception as e:
        print("poll err", repr(e), flush=True)
    time.sleep(15)
print("MONITOR_DONE", flush=True)

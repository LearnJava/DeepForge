#!/usr/bin/env python3
"""Мониторинг прогона v2: все события оркестратора/сессий/задач + статусы сессий."""
import json, sys, time, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
IDS = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))

def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")

after = 0
deadline = time.time() + 40 * 60
last_states = {}
while time.time() < deadline:
    try:
        d = get(f"/api/v1/events?after={after}&limit=200")
        for e in d.get("items", []):
            after = max(after, e.get("id", 0))
            t = e.get("type", "")
            if not any(k in t for k in ("ORCHESTRATOR", "SESSION", "TASK", "AGENT", "WORKER", "CODE_", "REVIEW", "QUALITY")):
                continue
            p = e.get("payload", {}) or {}
            brief = {k: p[k] for k in ("title", "status", "reason", "error", "code", "session_id", "agent_id", "runtime", "model", "task_id", "role") if k in p}
            print(f"[{e.get('created_at','')[11:19]}] {t} {json.dumps(brief, ensure_ascii=False)[:230]}", flush=True)
        a = get(f"/api/v1/agents?project_id={IDS['project_id']}")
        for ag in a.get("items", []):
            s = get(f"/api/v1/agents/{ag['id']}/sessions")
            for x in s.get("items", []):
                key = x["id"]
                st = x.get("status") or x.get("state")
                if last_states.get(key) != st:
                    last_states[key] = st
                    print(f"SESSION {ag['name']}: {st} ({key[:8]})", flush=True)
    except Exception as e:
        print("poll err", repr(e), flush=True)
    time.sleep(20)
print("MONITOR_DONE", flush=True)

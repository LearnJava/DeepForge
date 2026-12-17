#!/usr/bin/env python3
"""Мониторинг v3: все значимые события (кроме health/credential-шума), 60 минут."""
import json, sys, time, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
IDS = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))
SKIP = ("PROVIDER_HEALTH", "CREDENTIAL_UPDATED", "GATEWAY_TOKEN")

def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")

after = 0
deadline = time.time() + 60 * 60
last = {}
while time.time() < deadline:
    try:
        d = get(f"/api/v1/events?after={after}&limit=200")
        for e in d.get("items", []):
            after = max(after, e.get("id", 0))
            t = e.get("type", "")
            if any(t.startswith(s) for s in SKIP):
                continue
            p = e.get("payload", {}) or {}
            brief = {k: p[k] for k in ("title", "status", "reason", "error", "code", "session_id", "agent_id", "runtime", "model", "role", "question") if k in p}
            print(f"[{e.get('created_at','')[11:19]}] {t} {json.dumps(brief, ensure_ascii=False)[:240]}", flush=True)
        a = get(f"/api/v1/agents?project_id={IDS['project_id']}")
        for ag in a.get("items", []):
            s = get(f"/api/v1/agents/{ag['id']}/sessions")
            for x in s.get("items", []):
                st = x.get("status") or x.get("state")
                if last.get(x["id"]) != st:
                    last[x["id"]] = st
                    print(f"SESSION {ag['name']}: {st} ({x['id'][:8]})", flush=True)
    except Exception as e:
        print("poll err", repr(e), flush=True)
    time.sleep(20)
print("MONITOR_DONE", flush=True)

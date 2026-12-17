#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
T3 = "73b2ba12-8639-4477-9b63-b86fdebbe6c5"
t = get(f"/api/v1/tasks/{T3}")
print("task3 status:", t.get("status"), "returns:", t.get("returns_count"))
tr = get(f"/api/v1/tasks/{T3}/test-runs")
for x in tr.get("items", [])[-3:]:
    print("TEST RUN:", json.dumps({k: x.get(k) for k in ("id", "status", "command", "exit_code", "started_at", "finished_at") if k in x}, ensure_ascii=False))
    out = x.get("output") or x.get("log") or ""
    print("OUTPUT tail:", str(out)[-800:])
    print("keys:", list(x.keys()))
q = get(f"/api/v1/tasks/{T3}/quality")
print("QUALITY:", json.dumps(q, ensure_ascii=False)[:600])

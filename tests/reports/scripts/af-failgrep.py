#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
for rid, label in [("3eb82e64-f7fa-4ae9-9276-180afb75b450", "task3")]:
    pass
tr = get("/api/v1/tasks/733bb804-db61-4341-be95-3a742e788e86/test-runs")
x = tr.get("items", [])[-1]
full = get(f"/api/v1/test-runs/{x['id']}")
log = str(full.get("log", ""))
for i, line in enumerate(log.splitlines()):
    if "FAIL" in line or "cannot" in line or "Error" in line or "ОШИБКА" in line:
        print(line[:220])

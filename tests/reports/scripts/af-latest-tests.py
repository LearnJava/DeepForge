#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
for tid, label in [("733bb804-db61-4341-be95-3a742e788e86", "minio"), ("73b2ba12-8639-4477-9b63-b86fdebbe6c5", "task3")]:
    tr = get(f"/api/v1/tasks/{tid}/test-runs")
    items = tr.get("items", [])
    if not items:
        print(label, "no runs"); continue
    x = items[-1]
    print(label, x.get("status"), "exit:", x.get("exit_code"), "commit:", str(x.get("commit_hash"))[:8], "finished:", x.get("finished_at", "")[11:19])
    full = get(f"/api/v1/test-runs/{x['id']}")
    print("LOG tail:", str(full.get("log", ""))[-600:])

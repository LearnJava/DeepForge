#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
t = get("/api/v1/tasks/73b2ba12-8639-4477-9b63-b86fdebbe6c5")
print("task3 budget:", json.dumps(t.get("budget"), ensure_ascii=False))
print("task3 verification:", t.get("verification_command"), "timeout:", t.get("timeout_seconds"))
e = get(f"/api/v1/projects/{PROJ}/tasks?kind=epic&limit=20")
for x in e.get("items", []):
    if x["id"].startswith("bfd29a49"):
        print("epic4 budget:", json.dumps(x.get("budget"), ensure_ascii=False))
after = 0
found = []
while True:
    d = get(f"/api/v1/events?after={after}&limit=200")
    items = d.get("items", [])
    if not items:
        break
    for x in items:
        after = max(after, x["id"])
        if "BUDGET" in x.get("type", ""):
            found.append(x)
    if len(items) < 200:
        break
for x in found[-6:]:
    print(x.get("created_at", "")[11:19], x.get("type"), json.dumps(x.get("payload", {}), ensure_ascii=False)[:350])

#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
print("== all sessions (all agents) ==")
a = get(f"/api/v1/agents?project_id={PROJ}")
for ag in a.get("items", []):
    s = get(f"/api/v1/agents/{ag['id']}/sessions")
    for x in s.get("items", []):
        print(ag["name"], x["id"][:8], x.get("status"), "reason:", x.get("reason"),
              "tokens:", x.get("spent_tokens"), "task:", str(x.get("task_id"))[:8],
              "failure:", str(x.get("last_failure"))[:100])
print("== tasks by status/type ==")
t = get(f"/api/v1/projects/{PROJ}/tasks?limit=100")
for x in t.get("items", []):
    if x.get("kind") in ("task", "subtask"):
        print(x.get("kind"), x.get("status"), x.get("task_type"), x["id"][:8], x.get("title", "")[:70])
print("== pending approvals ==")
aps = get(f"/api/v1/projects/{PROJ}/approvals?limit=50")
for x in aps.get("items", []):
    if x.get("decision") == "pending":
        print(x["id"][:8], x.get("kind"), str(x.get("action"))[:120], "task:", str(x.get("task_id"))[:8])
print("== epics ==")
for x in t.get("items", []):
    if x.get("kind") == "epic":
        print(x.get("status"), x["id"][:8], x.get("title", "")[:80])

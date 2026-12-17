#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
print("== project/role budgets ==")
print(json.dumps(get(f"/api/v1/projects/{PROJ}/budgets"), ensure_ascii=False)[:800])
for tid, label in [("73b2ba12-8639-4477-9b63-b86fdebbe6c5", "task3"), ("bfd29a49", "epic4")]:
    pass
t = get("/api/v1/tasks/73b2ba12-8639-4477-9b63-b86fdebbe6c5")
print("== task3 contract budget ==", json.dumps(t.get("contract", {}).get("budget", t.get("budget")), ensure_ascii=False)[:300])
print("task3 keys:", list(t.keys()))
e = get(f"/api/v1/projects/{PROJ}/tasks?kind=epic&limit=20")
for x in e.get("items", []):
    if x["id"].startswith("bfd29a49"):
        print("epic4 budget:", json.dumps(x.get("contract", {}).get("budget", x.get("budget")), ensure_ascii=False)[:300])
s = get("/api/v1/sessions/3f508b73-f82b-4f20-902b-e26e0ff15f67")
print("dev session:", json.dumps({k: s.get(k) for k in ("status", "reason", "spent_tokens", "last_failure")}, ensure_ascii=False))
s2 = get("/api/v1/sessions/77b3922d")if False else None
a = get(f"/api/v1/agents?project_id={PROJ}")
for ag in a.get("items", []):
    if ag["role"] == "teamlead":
        ss = get(f"/api/v1/agents/{ag['id']}/sessions")
        for x in ss.get("items", []):
            if x["id"].startswith("77b3922d"):
                full = get(f"/api/v1/sessions/{x['id']}")
                print("TL session:", json.dumps({k: full.get(k) for k in ("status", "reason", "spent_tokens", "task_id")}, ensure_ascii=False))

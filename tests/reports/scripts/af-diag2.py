#!/usr/bin/env python3
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
SERVER = "http://127.0.0.1:8080"
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
IDS = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))
PROJ = IDS["project_id"]

def api(path):
    req = urllib.request.Request(SERVER + path, headers={"Authorization": "Bearer " + ADMIN})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        return {"_http_error": e.code, "_body": e.read().decode()[:300]}

print("== epic ==")
e = api(f"/api/v1/tasks/{IDS['epic_id']}")
print(json.dumps({k: e.get(k) for k in ("title", "status", "kind")}, ensure_ascii=False))

print("== events (last 25, project) ==")
d = api(f"/api/v1/events?after=0&limit=500")
items = d.get("items", d if isinstance(d, list) else [])
mine = [x for x in items if x.get("project_id") in (PROJ, None)]
for x in mine[-25:]:
    p = x.get("payload", {}) or {}
    brief = {k: p[k] for k in ("title", "status", "reason", "error", "code", "session_id", "agent_id", "runtime", "model") if k in p}
    print(x.get("id"), x.get("type"), json.dumps(brief, ensure_ascii=False)[:200])

print("== agents & sessions ==")
a = api(f"/api/v1/agents?project_id={PROJ}")
for ag in a.get("items", a if isinstance(a, list) else []):
    s = api(f"/api/v1/agents/{ag['id']}/sessions")
    sl = s.get("items", s if isinstance(s, list) else [])
    print(ag.get("name"), ag.get("role"), "sessions:", len(sl))
    for x in sl[-3:]:
        print("  ", json.dumps({k: x.get(k) for k in ("id", "state", "status", "runtime", "model", "created_at", "stop_reason", "error") if k in x}, ensure_ascii=False)[:250])

print("== tasks of project ==")
t = api(f"/api/v1/projects/{PROJ}/tasks")
tl = t.get("items", t if isinstance(t, list) else [])
print("count:", len(tl))
for x in tl[:15]:
    print("  ", x.get("kind"), x.get("status"), x.get("title"))

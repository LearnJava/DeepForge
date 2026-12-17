import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://127.0.0.1:8080"
token = open(r"D:\GoProjects\agentforge\admin.token", encoding="utf-8").read().strip()

def get(path):
    req = urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"_http_error": e.code, "_body": e.read().decode("utf-8", "replace")[:300]}
    except Exception as e:
        return {"_error": str(e)}

agents = get("/api/v1/agents?role=developer&limit=50")
if "_error" in agents or "_http_error" in agents:
    print("AGENTS QUERY FAILED:", json.dumps(agents, ensure_ascii=False))
    sys.exit(0)

items = agents.get("items", agents if isinstance(agents, list) else [])
print(f"developer agents: {len(items)}")
for a in items:
    keep = {k: a.get(k) for k in ("id", "name", "role", "status", "state", "runtime_id", "model_id", "project_id", "updated_at") if k in a}
    print(json.dumps(keep, ensure_ascii=False))
    sess = get(f"/api/v1/agents/{a['id']}/sessions?limit=5")
    sitems = sess.get("items", sess if isinstance(sess, list) else [])
    for s in sitems:
        keep = {k: s.get(k) for k in ("id", "state", "status", "task_id", "error", "stop_reason", "started_at", "stopped_at", "updated_at") if k in s}
        print("  session:", json.dumps(keep, ensure_ascii=False))

ev = get("/api/v1/events?limit=25")
eitems = ev.get("items", ev if isinstance(ev, list) else [])
print(f"\nlast events: {len(eitems)}")
for e in eitems:
    keep = {k: e.get(k) for k in ("type", "kind", "created_at", "agent_id", "task_id", "session_id", "payload", "details", "message") if k in e}
    txt = json.dumps(keep, ensure_ascii=False)
    print(txt[:400])

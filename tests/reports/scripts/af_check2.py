import json, sys, urllib.request, datetime
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://127.0.0.1:8080"
token = open(r"D:\GoProjects\agentforge\admin.token", encoding="utf-8").read().strip()
AGENT = "8f687e50-cb95-4874-b567-9f3d734c9b2e"
S_STOP = "e89d2cc1-6fa4-4d3c-a45c-be22206b85b1"
S_RUN = "db746a7d-a836-4d2a-99b1-3a8a5ea76fee"
T_STOP = "1281978f-7420-4b54-9331-d737fc284413"
T_RUN = "73c2ec77-8a5e-491e-ae74-a92d9c3b193f"

def get(path):
    req = urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=10) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"_http_error": e.code, "_body": e.read().decode("utf-8", "replace")[:300]}
    except Exception as e:
        return {"_error": str(e)}

def show(label, obj, keys=None, maxlen=600):
    if keys:
        obj = {k: obj.get(k) for k in keys if k in obj}
    print(label, json.dumps(obj, ensure_ascii=False)[:maxlen])

print("now:", datetime.datetime.now().astimezone().isoformat())
show("STOPPED SESSION:", get(f"/api/v1/sessions/{S_STOP}"), maxlen=1500)
show("RUNNING SESSION:", get(f"/api/v1/sessions/{S_RUN}"), maxlen=1500)
show("TASK stopped:", get(f"/api/v1/tasks/{T_STOP}"), ("id","title","status","type","assigned_agent_id","updated_at"))
show("TASK running:", get(f"/api/v1/tasks/{T_RUN}"), ("id","title","status","type","assigned_agent_id","updated_at"))
show("WORKERS:", get("/api/v1/workers"), maxlen=1200)

ev = get(f"/api/v1/events?aggregate_id={AGENT}&limit=100")
items = ev.get("items", [])
print(f"\nagent events: {len(items)}")
for e in items[-30:]:
    show(" ", e, ("id","type","created_at","payload"), 500)

sev = get(f"/api/v1/sessions/{S_STOP}/events?limit=50")
sitems = sev.get("items", sev if isinstance(sev, list) else [])
print(f"\nstopped-session events: {len(sitems)}")
for e in sitems[-15:]:
    show(" ", e, ("id","type","kind","created_at","payload","data"), 500)

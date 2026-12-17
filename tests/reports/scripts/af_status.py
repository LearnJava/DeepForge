import json, sys, urllib.request, datetime
sys.stdout.reconfigure(encoding="utf-8")
BASE="http://127.0.0.1:8080"
token=open(r"D:\GoProjects\agentforge\admin.token",encoding="utf-8").read().strip()
def get(p):
    r=urllib.request.Request(BASE+p,headers={"Authorization":"Bearer "+token})
    try:
        with urllib.request.urlopen(r,timeout=10) as x: return json.loads(x.read().decode())
    except Exception as e: return {"_err":str(e)}
print("now:",datetime.datetime.now().astimezone().isoformat())
ag=get("/api/v1/agents?role=developer&limit=10")
for a in ag.get("items",[]):
    ss=get(f"/api/v1/agents/{a['id']}/sessions?limit=5")
    for s in ss.get("items",[]):
        print(json.dumps({k:s.get(k) for k in("id","status","reason","task_id","started_at","last_heartbeat_at")},ensure_ascii=False))

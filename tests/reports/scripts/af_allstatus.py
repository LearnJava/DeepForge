import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
BASE="http://127.0.0.1:8080"
token=open(r"D:\GoProjects\agentforge\admin.token",encoding="utf-8").read().strip()
H={"Authorization":"Bearer "+token}
def get(p):
    r=urllib.request.Request(BASE+p,headers=H)
    with urllib.request.urlopen(r,timeout=10) as x: return json.loads(x.read().decode())
LIVE={"queued","starting","running","waking","terminating"}
ags=get("/api/v1/agents?limit=100").get("items",[])
n=0
for a in ags:
    for s in get(f"/api/v1/agents/{a['id']}/sessions?limit=25").get("items",[]):
        if s["status"] in LIVE:
            n+=1; print("LIVE",a.get("name"),s["id"],s["status"])
print("agents:",len(ags),"live_sessions:",n)

import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
BASE="http://127.0.0.1:8080"
token=open(r"D:\GoProjects\agentforge\admin.token",encoding="utf-8").read().strip()
r=urllib.request.Request(BASE+"/api/v1/hosts?limit=20",headers={"Authorization":"Bearer "+token})
try:
    with urllib.request.urlopen(r,timeout=10) as x: d=json.loads(x.read().decode())
    for h in d.get("items",[]):
        print(json.dumps({k:h.get(k) for k in("id","name","online","status","last_heartbeat_at","slots_busy","slots") if k in h},ensure_ascii=False))
except urllib.error.HTTPError as e:
    print("HTTP",e.code,e.read().decode()[:200])

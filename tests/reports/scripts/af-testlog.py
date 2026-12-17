#!/usr/bin/env python3
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        return {"_err": e.code, "_body": e.read().decode()[:200]}
d = get("/api/v1/test-runs/3eb82e64-f7fa-4ae9-9276-180afb75b450")
print("keys:", list(d.keys()))
print(json.dumps({k: v for k, v in d.items() if k not in ("output", "log")}, ensure_ascii=False)[:600])
o = d.get("output") or d.get("log") or ""
print("LOG tail:", str(o)[-1200:])

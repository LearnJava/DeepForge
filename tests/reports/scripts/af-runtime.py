#!/usr/bin/env python3
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
CLAUDE_CODE = "00000000-0000-4000-8000-0000000000a1"

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print("HTTP", e.code, method, path, e.read().decode()[:250])
        raise

a = api("GET", f"/api/v1/agents?project_id={PROJ}")
for ag in a.get("items", a if isinstance(a, list) else []):
    if ag.get("runtime_id") != CLAUDE_CODE:
        api("PATCH", f"/api/v1/agents/{ag['id']}", {"runtime_id": CLAUDE_CODE})
    print(ag["name"], "-> claude-code")
print("RUNTIMES_OK")

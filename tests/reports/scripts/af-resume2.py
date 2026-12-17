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
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:250]}")
        return None
for sid, label in [("3f508b73-f82b-4f20-902b-e26e0ff15f67", "developer task3"),
                   ("77b3922d", "TL epic4")]:
    if label == "TL epic4":
        a = api("GET", f"/api/v1/agents?project_id={PROJ}")
        for ag in a.get("items", []):
            if ag["role"] == "teamlead":
                ss = api("GET", f"/api/v1/agents/{ag['id']}/sessions")
                for x in ss.get("items", []):
                    if x["id"].startswith("77b3922d"):
                        sid = x["id"]
    api("POST", f"/api/v1/sessions/{sid}/resume")
    print("resume sent:", label)
a = api("GET", f"/api/v1/agents?project_id={PROJ}")
if not any(x.get("role") == "researcher" for x in a.get("items", [])):
    r = api("POST", f"/api/v1/projects/{PROJ}/agents",
            {"name": "Исследователь", "template_code": "researcher", "runtime_id": CLAUDE_CODE})
    print("researcher created:", r and r["id"])
print("RESUME_OK")

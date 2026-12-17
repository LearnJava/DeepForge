#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
for sid in ["e89d2cc1-6fa4-4d3c-a45c-be22206b85b1", "db746a7d-a836-4d2a-99b1-3a8a5ea76fee",
            "fd976b54-05c8-458e-b957-a91a1b45fc61", "3f508b73-f82b-4f20-902b-e26e0ff15f67"]:
    s = get(f"/api/v1/sessions/{sid}")
    print("SESSION", sid[:8], json.dumps({k: s.get(k) for k in ("status", "state", "stop_reason", "reason", "error", "task_id", "usage", "tokens_used", "budget") if k in s}, ensure_ascii=False)[:400])
    print("  all keys:", list(s.keys()))
a = get(f"/api/v1/projects/{PROJ}/approvals")
for x in a.get("items", []):
    print("APPROVAL", json.dumps(x, ensure_ascii=False)[:700])

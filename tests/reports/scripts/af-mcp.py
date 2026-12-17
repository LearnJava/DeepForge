#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
for sid, label in [("e89d2cc1-6fa4-4d3c-a45c-be22206b85b1", "task1"), ("db746a7d-a836-4d2a-99b1-3a8a5ea76fee", "task2")]:
    print("=====", label)
    m = get(f"/api/v1/sessions/{sid}/mcp-calls")
    for x in m.get("items", []):
        print("MCP:", x.get("tool"), x.get("status"), str(x.get("error"))[:120], json.dumps(x.get("args", {}), ensure_ascii=False)[:150])
    after = 0
    texts = []
    while True:
        d = get(f"/api/v1/sessions/{sid}/events?after_seq={after}")
        items = d.get("items", [])
        if not items:
            break
        for e in items:
            after = max(after, e["seq"])
            if e.get("type") == "claude_code.text":
                texts.append(str((e.get("payload") or {}).get("text", "")))
        if len(items) < 100:
            break
    for t in texts[-2:]:
        print("LAST TEXT:", t.replace("\n", " ")[:600])

#!/usr/bin/env python3
import json, sys, urllib.request, collections
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
SID = "e89d2cc1-6fa4-4d3c-a45c-be22206b85b1"

def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")

print("== session events summary ==")
d = get(f"/api/v1/sessions/{SID}/events?after_seq=0")
items = d.get("items", d if isinstance(d, list) else [])
print("events:", len(items))
if items:
    print("first keys:", list(items[0].keys()))
kinds = collections.Counter(e.get("event") or e.get("type") for e in items)
print(kinds.most_common(12))
tools = collections.Counter()
big = []
for e in items:
    p = e.get("payload", {}) or {}
    t = e.get("event") or e.get("type") or ""
    if "tool_use" in t:
        name = p.get("name") or p.get("tool") or "?"
        tools[name] += 1
        inp = json.dumps(p.get("input", {}), ensure_ascii=False)
        if len(inp) > 300:
            big.append((name, inp[:200]))
print("tool_use:", tools.most_common(10))
for name, s in big[:8]:
    print("BIG INPUT:", name, s)
usage = [e for e in items if "usage" in (e.get("event") or e.get("type") or "").lower()]
for u in usage[-3:]:
    print("usage:", json.dumps(u.get("payload", {}), ensure_ascii=False)[:250])

print("== approvals ==")
a = get(f"/api/v1/projects/{PROJ}/approvals")
for x in a.get("items", a if isinstance(a, list) else []):
    print(json.dumps({k: x.get(k) for k in ("id", "kind", "status", "reason", "question", "created_at") if k in x}, ensure_ascii=False)[:300])

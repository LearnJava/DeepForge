#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
SID = "e89d2cc1-6fa4-4d3c-a45c-be22206b85b1"
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return json.loads(r.read().decode() or "{}")
after = 0
reads = []
results = []
texts = []
while True:
    d = get(f"/api/v1/sessions/{SID}/events?after_seq={after}")
    items = d.get("items", [])
    if not items:
        break
    for e in items:
        after = max(after, e["seq"])
        p = e.get("payload", {}) or {}
        t = e.get("type", "")
        if t == "claude_code.tool_use":
            reads.append((p.get("name"), json.dumps(p.get("input", {}), ensure_ascii=False)[:160]))
        elif t == "claude_code.tool_result":
            c = p.get("content") or p.get("text") or ""
            results.append(len(str(c)))
        elif t == "claude_code.text":
            texts.append(str(p.get("text", ""))[:400])
    if len(items) < 100:
        break
print("total events:", after)
for n, i in reads:
    print("TOOL:", n, i)
print("result sizes:", sorted(results, reverse=True)[:10])
for t in texts[-2:]:
    print("TEXT:", t.replace("\n", " ")[:400])

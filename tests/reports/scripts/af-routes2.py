#!/usr/bin/env python3
"""Независимость ревью: role-маршруты reviewer/auditor на qwen4-max + диагностика."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
CAT = json.load(open("/root/agentforge-dev/catalog.json", encoding="utf-8"))
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]
QWEN4 = CAT["model_id"]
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

routes = api("GET", "/api/v1/gateway/routes") or {}
rl = routes.get("items", [])
for role in ("reviewer", "auditor"):
    if any(r.get("role") == role and r.get("model_id") == QWEN4 for r in rl):
        print("route exists:", role); continue
    r = api("POST", "/api/v1/gateway/routes",
            {"tier": "standard", "role": role, "model_id": QWEN4, "priority": 5})
    print("route created:", role, "-> qwen4-max", r and r.get("id"))

print("== credchecker test run ==")
tr = api("GET", "/api/v1/tasks/ecb8d6b6-f6a4-4737-b053-41939bb2f9df/test-runs") or {}
items = tr.get("items", [])
if items:
    x = items[-1]
    full = api("GET", f"/api/v1/test-runs/{x['id']}") or {}
    log = str(full.get("log", ""))
    print("status:", x.get("status"), "exit:", x.get("exit_code"))
    for line in log.splitlines():
        if "FAIL" in line or "cannot" in line or "ОШИБКА" in line:
            print(line[:200])

print("== security flags ==")
after = 0
flags = []
while True:
    d = api("GET", f"/api/v1/events?after={after}&limit=200") or {}
    items = d.get("items", [])
    if not items:
        break
    for x in items:
        after = max(after, x["id"])
        if x.get("type") == "SECURITY_INJECTION_FLAGGED":
            flags.append(x)
    if len(items) < 200:
        break
for x in flags[-3:]:
    print(json.dumps(x.get("payload", {}), ensure_ascii=False)[:400])
print("ROUTES_DIAG_OK")

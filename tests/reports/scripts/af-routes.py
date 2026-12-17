#!/usr/bin/env python3
"""Каталог: модели подписки qwen3.8-max/flash + маршруты уровней под шаблоны ролей."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
SERVER = "http://127.0.0.1:8080"
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
CAT = json.load(open("/root/agentforge-dev/catalog.json", encoding="utf-8"))

def api(method, path, body=None):
    req = urllib.request.Request(SERVER + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:300]}")
        raise

models = api("GET", f"/api/v1/models?provider_id={CAT['provider_id']}")
mlist = models.get("items", models if isinstance(models, list) else [])
by_name = {m["name"]: m for m in mlist}
for name, display, tier in [
    ("qwen3.8-max", "Qwen 3.8 Max (подписка)", "standard"),
    ("qwen3.8-flash", "Qwen 3.8 Flash (подписка)", "utility"),
]:
    if name not in by_name:
        by_name[name] = api("POST", "/api/v1/models", {
            "provider_id": CAT["provider_id"], "name": name, "display_name": display,
            "tier": tier, "protocols": ["openai_chat_completions"],
            "context_window_tokens": 1000000})
    print("model:", name, by_name[name]["id"])

routes = api("GET", "/api/v1/gateway/routes")
rlist = routes.get("items", routes if isinstance(routes, list) else [])
want = {"elite": "qwen4-max", "standard": "qwen3.8-max", "utility": "qwen3.8-flash"}
for tier, name in want.items():
    r = next((x for x in rlist if x.get("tier") == tier and not x.get("role")), None)
    if not r:
        r = api("POST", "/api/v1/gateway/routes",
                {"tier": tier, "model_id": by_name[name]["id"], "priority": 10})
        print("route created:", tier, "->", name)
    elif r.get("model_id") != by_name[name]["id"]:
        api("PATCH", f"/api/v1/gateway/routes/{r['id']}", {"model_id": by_name[name]["id"]})
        print("route updated:", tier, "->", name)
    else:
        print("route ok:", tier, "->", name)
print("ROUTES_OK")

#!/usr/bin/env python3
"""AgentForge stage C: gateway catalog for the local qwen subscription + session token + probe."""
import json, os, sys, time, urllib.request, urllib.error

sys.stdout.reconfigure(encoding="utf-8")
ROOT = "/root/agentforge"
DEV = "/root/agentforge-dev"
os.makedirs(DEV, exist_ok=True)
SERVER = "http://127.0.0.1:8080"
GATEWAY = "http://127.0.0.1:8081"
ADMIN = open(f"{ROOT}/admin.token", encoding="utf-8").read().strip()
QWEN_CREDS = "/mnt/c/Users/konstantin/.qwen/subscription_credentials.json"
OAUTH_TOKEN_URL = "https://chat.qwen.ai/api/v1/oauth2/token"
OAUTH_CLIENT_ID = "f0304373b74a44d2b584a3fb70ca9e56"


def api(method, path, body=None, token=ADMIN, base=SERVER):
    req = urllib.request.Request(base + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + token, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=120) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:500]}")
        raise


def current_access_token():
    # Обновление делает Windows-скрипт qwen-token-refresh.mjs (OAuth-хост пускает только
    # Node fetch); здесь берём уже свежий токен, сохранённый им.
    t = json.load(open("/mnt/d/Temp/opencode/qwen-tokens.json", encoding="utf-8"))
    if t.get("expiresAt", 0) < time.time() * 1000 + 60_000:
        sys.exit("qwen access token истёк — сначала запустите qwen-token-refresh.mjs на Windows")
    return t["access_token"]

# wait for readiness
for i in range(60):
    try:
        with urllib.request.urlopen(SERVER + "/readyz", timeout=5) as r:
            if r.status == 200:
                break
    except Exception:
        pass
    time.sleep(2)
else:
    sys.exit("server not ready")
print("server ready")

# project (idempotent by slug)
projects = api("GET", "/api/v1/projects")
plist = projects.get("items", projects if isinstance(projects, list) else [])
proj = next((p for p in plist if p.get("slug") == "dev"), None)
if not proj:
    proj = api("POST", "/api/v1/projects", {"name": "Development", "slug": "dev",
        "description": "Локальная разработка через шлюз AgentForge"})
print("project:", proj["id"])

# provider (idempotent by name)
providers = api("GET", "/api/v1/providers")
plist = providers.get("items", providers if isinstance(providers, list) else [])
prov = next((p for p in plist if p.get("name") == "qwen-subscription"), None)
if not prov:
    prov = api("POST", "/api/v1/providers", {
        "name": "qwen-subscription", "region": "intl",
        "endpoints": {"openai_chat_completions": "https://api.qwen.ai/compatible-mode"},
        "exhaustion_patterns": []})
print("provider:", prov["id"])

# credential: fresh subscription access token
access = current_access_token()
creds = api("GET", f"/api/v1/credentials?provider_id={prov['id']}")
clist = creds.get("items", creds if isinstance(creds, list) else [])
cred = next((c for c in clist if c.get("label") == "qwen.ai subscription"), None)
if not cred:
    cred = api("POST", "/api/v1/credentials", {
        "provider_id": prov["id"], "kind": "subscription", "label": "qwen.ai subscription",
        "tariff": "qwen code subscription", "secret": access, "concurrency_limit": 4})
else:
    cred = api("PATCH", f"/api/v1/credentials/{cred['id']}", {"secret": access, "state": "active"})
print("credential:", cred["id"])

# model (idempotent by name within provider)
models = api("GET", f"/api/v1/models?provider_id={prov['id']}")
mlist = models.get("items", models if isinstance(models, list) else [])
model = next((m for m in mlist if m.get("name") == "qwen4-max"), None)
if not model:
    model = api("POST", "/api/v1/models", {
        "provider_id": prov["id"], "name": "qwen4-max", "display_name": "Qwen4 Max (подписка)",
        "tier": "elite", "protocols": ["openai_chat_completions"],
        "context_window_tokens": 1000000})
print("model:", model["id"])
json.dump({"credential_id": cred["id"], "provider_id": prov["id"],
           "project_id": proj["id"], "model_id": model["id"]},
          open(f"{DEV}/catalog.json", "w", encoding="utf-8"))

# gateway session token (one per setup; revoke previous dev tokens is manual)
tok = api("POST", "/api/v1/gateway/tokens", {"project_id": proj["id"], "model_id": model["id"]})
secret = tok.get("secret") or tok.get("token")
if not secret:
    print("token response:", json.dumps(tok)[:400]); sys.exit("no secret in token response")
with open(f"{DEV}/gateway.token", "w", encoding="utf-8") as f:
    f.write(secret)
os.chmod(f"{DEV}/gateway.token", 0o600)
print("gateway token issued:", tok["id"])

# probe through the gateway (OpenAI chat entry, transparent pass-through)
probe = api("POST", "/v1/chat/completions", {
    "model": "qwen4-max", "max_tokens": 32,
    "messages": [{"role": "user", "content": "Ответь одним словом: ok"}]},
    token=secret, base=GATEWAY)
text = probe.get("choices", [{}])[0].get("message", {}).get("content", "")
print("probe answer:", text[:120])
usage = probe.get("usage", {})
print("probe usage:", usage)
print("STAGE_C_OK")

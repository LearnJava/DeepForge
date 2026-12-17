#!/usr/bin/env python3
"""AgentForge stage D: agent CLIs in WSL, tier routes, worker registration and start."""
import json, os, subprocess, sys, time, urllib.request, urllib.error

sys.stdout.reconfigure(encoding="utf-8")
ROOT = "/root/agentforge"
DEV = "/root/agentforge-dev"
SERVER = "http://127.0.0.1:8080"
ADMIN = open(f"{ROOT}/admin.token", encoding="utf-8").read().strip()
CAT = json.load(open(f"{DEV}/catalog.json", encoding="utf-8"))
ENV = dict(os.environ, PATH="/root/node22/bin:/root/go-sdk/go/bin:/root/go-sdk/bin:" + os.environ["PATH"],
           HOME="/root")


def api(method, path, body=None):
    req = urllib.request.Request(SERVER + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:400]}")
        raise


print("== agent CLIs (pinned versions, docs/DEV_SETUP.md §10) ==")
subprocess.run(["/root/node22/bin/npm", "install", "-g", "--prefix", "/root/node22",
                "@anthropic-ai/claude-code@2.1.319", "@openai/codex@0.177.1"],
               env=ENV, check=True, stdout=subprocess.DEVNULL)
for cli in ("claude", "codex"):
    v = subprocess.run([f"/root/node22/bin/{cli}", "--version"], env=ENV,
                       capture_output=True, text=True).stdout.strip()
    print(cli, v)

print("== tier routes -> qwen4-max ==")
routes = api("GET", "/api/v1/gateway/routes")
rlist = routes.get("items", routes if isinstance(routes, list) else [])
for tier in ("elite", "standard", "utility"):
    if any(r.get("tier") == tier and r.get("model_id") == CAT["model_id"] for r in rlist):
        print(tier, "route exists")
        continue
    api("POST", "/api/v1/gateway/routes", {"tier": tier, "model_id": CAT["model_id"], "priority": 10})
    print(tier, "route created")

print("== worker token ==")
hosts = api("GET", "/api/v1/hosts")
hlist = hosts.get("items", hosts if isinstance(hosts, list) else [])
if any(h.get("host") == "wsl-dev" for h in hlist):
    sys.exit("host wsl-dev already registered; reuse its token file or delete the host")
w = api("POST", "/api/v1/workers", {"host": "wsl-dev"})
with open(f"{DEV}/worker.token", "w", encoding="utf-8") as f:
    f.write(w["token"])
os.chmod(f"{DEV}/worker.token", 0o600)
print("worker created:", w["id"])

print("== worker start (stand, sandbox=none) ==")
os.makedirs(f"{DEV}/sessions", exist_ok=True)
os.makedirs(f"{DEV}/worktrees", exist_ok=True)
log = open(f"{DEV}/worker.log", "ab")
subprocess.Popen(
    [f"{ROOT}/bin/agentforge-worker", "run",
     "--server", SERVER, "--token-file", f"{DEV}/worker.token",
     "--pid-file", f"{DEV}/worker.pid",
     "--sessions-root", f"{DEV}/sessions", "--worktree-root", f"{DEV}/worktrees",
     "--sandbox=none", "--sandbox-net=off"],
    cwd=ROOT, env=ENV, stdout=log, stderr=log, stdin=subprocess.DEVNULL, start_new_session=True)
time.sleep(5)
hosts = api("GET", "/api/v1/hosts")
hlist = hosts.get("items", hosts if isinstance(hosts, list) else [])
me = next((h for h in hlist if h.get("host") == "wsl-dev"), None)
print("host:", json.dumps(me, ensure_ascii=False)[:600] if me else "NOT REGISTERED")
print(open(f"{DEV}/worker.log", encoding="utf-8", errors="replace").read()[-800:])
print("STAGE_D_OK")

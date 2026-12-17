import sqlite3, sys, os, json, time, urllib.request, urllib.error, urllib.parse
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.expanduser("~/.local/share/opencode/opencode.db")
db = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
rows = db.execute("select id, integration_id, label, value, active from credential").fetchall()
for r in rows:
    print("id:", r[0], "integration:", r[1], "label:", r[2], "active:", r[4], "value_len:", len(r[3] or ""))
q = next((r for r in rows if "qwen" in (r[1] or "").lower()), None)
if not q:
    sys.exit("no qwen credential")
v = json.loads(q[3])
def mask(o):
    if isinstance(o, dict):
        return {k: ("***" + str(x)[-4:] if isinstance(x, str) and len(x) > 12 and any(s in k.lower() for s in ("access", "refresh", "token", "secret")) else mask(x)) for k, x in o.items()}
    return o
print("value structure:", json.dumps(mask(v), ensure_ascii=False)[:600])
refresh = v.get("refresh") or v.get("refresh_token")
if not refresh:
    sys.exit("no refresh token in credential")
body = urllib.parse.urlencode({"grant_type": "refresh_token", "client_id": "qwen-code-cli",
                               "refresh_token": refresh}).encode()
req = urllib.request.Request("https://auth.qwen.ai/api/oauth/token", data=body,
    headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        nd = json.loads(r.read().decode())
    print("REFRESH OK. expires_in:", nd.get("expires_in"), "rotated:", bool(nd.get("refresh_token")))
    out = {"access_token": nd["access_token"], "refresh_token": nd.get("refresh_token") or refresh,
           "token_type": nd.get("token_type", "Bearer"), "expires_in": nd.get("expires_in", 900),
           "scope": nd.get("scope", "model:invoke profile:read"),
           "expiresAt": int(time.time() * 1000) + nd.get("expires_in", 900) * 1000}
    tmp = r"D:\Temp\opencode\qwen-tokens.json"
    json.dump(out, open(tmp, "w", encoding="utf-8"))
    print("saved to", tmp)
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode()[:300])

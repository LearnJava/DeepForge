import sqlite3, sys, os, json, time, urllib.request, urllib.error, urllib.parse
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.expanduser("~/.local/share/opencode/opencode.db")
db = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
q = db.execute("select value from credential where integration_id='qwen'").fetchone()
v = json.loads(q[0])
body = urllib.parse.urlencode({"grant_type": "refresh_token", "client_id": "qwen-code-cli",
                               "refresh_token": v["refresh"]}).encode()
req = urllib.request.Request("https://auth.qwen.ai/api/oauth/token", data=body,
    headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        raw = r.read()
        print("status:", r.status, "headers:", dict(r.headers))
        print("body[:300]:", raw[:300])
        nd = json.loads(raw.decode())
    out = {"access_token": nd["access_token"], "refresh_token": nd.get("refresh_token") or v["refresh"],
           "token_type": nd.get("token_type", "Bearer"), "expires_in": nd.get("expires_in", 900),
           "scope": nd.get("scope", "model:invoke profile:read"),
           "expiresAt": int(time.time() * 1000) + nd.get("expires_in", 900) * 1000}
    tmp = r"D:\Temp\opencode\qwen-tokens.json"
    json.dump(out, open(tmp, "w", encoding="utf-8"))
    print("REFRESH OK, saved. rotated:", bool(nd.get("refresh_token")))
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode()[:300])

import sys, json, os, time, urllib.request, urllib.error, urllib.parse
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.join(os.path.expanduser("~"), ".qwen", "subscription_credentials.json")
d = json.load(open(p, encoding="utf-8"))
print("file clientId:", d.get("clientId"), "baseUrl:", d.get("baseUrl"))
body = urllib.parse.urlencode({
    "grant_type": "refresh_token",
    "client_id": "qwen-code-cli",
    "refresh_token": d["tokens"]["refresh_token"]}).encode()
req = urllib.request.Request("https://auth.qwen.ai/api/oauth/token", data=body,
    headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        nd = json.loads(r.read().decode())
    t = d["tokens"]
    t["access_token"] = nd["access_token"]
    if nd.get("refresh_token"): t["refresh_token"] = nd["refresh_token"]
    t["expires_in"] = nd.get("expires_in", 900)
    t["expiresAt"] = int(time.time() * 1000) + t["expires_in"] * 1000
    tmp = p + ".tmp"
    json.dump(d, open(tmp, "w", encoding="utf-8"), ensure_ascii=False, indent=2)
    os.replace(tmp, p)
    print("REFRESH OK, saved. expires_in:", nd.get("expires_in"), "rotated:", bool(nd.get("refresh_token")))
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode()[:300])

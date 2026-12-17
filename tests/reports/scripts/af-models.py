import sqlite3, sys, os, json, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.expanduser("~/.local/share/opencode/opencode.db")
db = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
v = json.loads(db.execute("select value from credential where integration_id='qwen'").fetchone()[0])
db.close()
req = urllib.request.Request("https://api.qwen.ai/compatible-mode/v1/models",
    headers={"Authorization": "Bearer " + v["access"], "Accept": "application/json",
             "User-Agent": "QwenCode/0.29.0 (win32; x64)"})
try:
    with urllib.request.urlopen(req, timeout=30) as r:
        d = json.loads(r.read().decode())
    for m in d.get("data", []):
        print(m.get("id"), "| ctx:", m.get("context_window_tokens"))
except urllib.error.HTTPError as e:
    print("HTTP", e.code, e.read().decode()[:200])

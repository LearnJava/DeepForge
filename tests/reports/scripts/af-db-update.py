import sqlite3, sys, os, json, time
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.expanduser("~/.local/share/opencode/opencode.db")
tok = json.load(open(r"D:\Temp\opencode\qwen-tokens.json", encoding="utf-8"))
db = sqlite3.connect(p, timeout=15)
row = db.execute("select id, value, time_updated from credential where integration_id='qwen'").fetchone()
v = json.loads(row[1])
print("old time_updated:", row[2], "old expires:", v.get("expires"))
v["access"] = tok["access_token"]
v["refresh"] = tok["refresh_token"]
v["expires"] = tok["expiresAt"]
now = int(time.time() * 1000)
db.execute("update credential set value=?, time_updated=? where id=?", (json.dumps(v), now, row[0]))
db.commit()
chk = json.loads(db.execute("select value from credential where id=?", (row[0],)).fetchone()[0])
print("updated: refresh tail", chk["refresh"][-4:], "expires", chk["expires"], "match:", chk["refresh"] == tok["refresh_token"])
db.close()

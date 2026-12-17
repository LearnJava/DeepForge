import sqlite3, sys, os, json
sys.stdout.reconfigure(encoding="utf-8")
p = os.path.expanduser("~/.local/share/opencode/opencode.db")
db = sqlite3.connect(f"file:{p}?mode=ro", uri=True)
tables = [r[0] for r in db.execute("select name from sqlite_master where type='table'")]
print("tables:", tables)
for t in tables:
    if any(k in t.lower() for k in ("credential", "auth", "integration", "connection")):
        cols = [c[1] for c in db.execute(f"pragma table_info({t})")]
        n = db.execute(f"select count(*) from {t}").fetchone()[0]
        print(t, cols, "rows:", n)

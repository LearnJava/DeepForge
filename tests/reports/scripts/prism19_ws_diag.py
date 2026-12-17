"""Диагностика PRISM-19: почему живое окно не видит пространство из workspaces.db."""
from __future__ import annotations

import json
import sqlite3
import sys
import time
from pathlib import Path

REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work")
sys.path.insert(0, str(REPO / "scripts"))
sys.stdout.reconfigure(encoding="utf-8")

from auth_live_probe import Client  # noqa: E402
import prism19_live_probe as P  # noqa: E402

exe = REPO / "target/dev-release/lumen.exe"
data = exe.parent / "data"
print("data dir:", data)
print("files:", sorted(p.name for p in data.glob("*.db*")))

server = P.start_server()
url = f"http://127.0.0.1:{server.prism_port}/"
db = sqlite3.connect(data / "workspaces.db")
print("tables:", db.execute("SELECT name FROM sqlite_master WHERE type='table'").fetchall())
row = db.execute("SELECT id,name,color FROM workspaces WHERE name = ?", (P.WS_NAME,)).fetchone()
if row is None:
    cur = db.execute(
        "INSERT INTO workspaces (name, color, icon, cookie_partition, created_at, position)"
        " VALUES (?, ?, '', NULL, 0, 0)",
        (P.WS_NAME, "#8B5CF6"),
    )
    db.commit()
    print("inserted id", cur.lastrowid)
else:
    print("already there", row)
print("all rows:", db.execute("SELECT id,name,color,position FROM workspaces").fetchall())
st = sqlite3.connect(data / "settings.db")
print("active_workspace:", st.execute("SELECT value FROM browser_settings WHERE key='active_workspace'").fetchall())
ws_id = db.execute("SELECT id FROM workspaces WHERE name = ?", (P.WS_NAME,)).fetchone()[0]
st.execute(
    "INSERT INTO browser_settings(key,value) VALUES('active_workspace',?) "
    "ON CONFLICT(key) DO UPDATE SET value=excluded.value",
    (str(ws_id),),
)
st.execute(
    "INSERT INTO browser_settings(key,value) VALUES('skin','prism') "
    "ON CONFLICT(key) DO UPDATE SET value='prism'",
)
st.commit()
print("settings after:", st.execute("SELECT key,value FROM browser_settings WHERE key in ('active_workspace','skin')").fetchall())
db.close()   # проверка: не мешает ли открытое соединение браузеру перевести БД в WAL
st.close()

proc, log, port = P.open_window(exe, url, Path("D:/Temp/opencode/prism19-diag-win"))
try:
    client = Client(port, log)
    P.ready(client)
    time.sleep(1.0)
    nodes = P.chrome_nodes(client)
    ws_rows = [n for n in nodes if P.WS_NAME in (n.get("name") or "")]
    print("rail rows with the workspace name:", [(n.get("role"), n.get("bounds")) for n in ws_rows][:4])
    img = P.screenshot(client, "#para")
    print("underline (ws, grey):", P.underline_row(img, P.WORKSPACE, P.NO_ACCOUNT_GREY))
    print("underline (rail grey, grey):", P.underline_row(img, P.RAIL_GREY, P.NO_ACCOUNT_GREY))
    text = log.read_text(encoding="utf-8", errors="replace")
    hits = [ln for ln in text.splitlines() if "workspace" in ln.lower() or "пространств" in ln]
    print("log lines:", hits[:10])
finally:
    P.stop(proc)
    server.shutdown()
    db = sqlite3.connect(data / "workspaces.db")
    db.execute("DELETE FROM workspaces WHERE name = ?", (P.WS_NAME,))
    db.commit()
    db.close()
    st = sqlite3.connect(data / "settings.db")
    st.execute("DELETE FROM browser_settings WHERE key = 'active_workspace'")
    st.commit()
    st.close()

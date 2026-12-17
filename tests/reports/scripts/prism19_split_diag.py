"""Диагностика: открылся ли сплит после Ctrl+\\ (чем это измерить изживого окна)."""
from __future__ import annotations

import sys
from pathlib import Path

REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work")
sys.path.insert(0, str(REPO / "scripts"))
sys.stdout.reconfigure(encoding="utf-8")

from auth_live_probe import Client  # noqa: E402
import prism19_live_probe as P  # noqa: E402

exe = REPO / "target/dev-release/lumen.exe"
server = P.start_server()
url = f"http://127.0.0.1:{server.prism_port}/"
proc, log, port = P.open_window(exe, url, Path("D:/Temp/opencode/prism19-diag-split"))
try:
    client = Client(port, log)
    P.ready(client)
    before = P.js(client, "document.documentElement.clientWidth + 'x' + document.documentElement.clientHeight")
    print("до:", before, "| inner:", P.js(client, "window.innerWidth"))
    P.send_os_keys([P.VK_CONTROL, P.VK_BACKSLASH])
    import time

    time.sleep(1.2)
    after = P.js(client, "document.documentElement.clientWidth + 'x' + document.documentElement.clientHeight")
    print("после Ctrl+\\:", after, "| inner:", P.js(client, "window.innerWidth"))
    names = [n.get("name") for n in P.chrome_nodes(client) if n.get("bounds") and "сплит" in (n.get("name") or "").lower()]
    print("узлы со словом «сплит»:", names[:5])
finally:
    P.stop(proc)
    server.shutdown()

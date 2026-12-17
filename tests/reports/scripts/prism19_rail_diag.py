"""Диагностика: узлы рейки «Призмы» с геометрией — чем нажимается «＋ пр-во»."""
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
proc, log, port = P.open_window(exe, url, Path("D:/Temp/opencode/prism19-diag-rail"))
try:
    client = Client(port, log)
    P.ready(client)
    nodes = P.chrome_nodes(client)
    left = [n for n in nodes if n.get("bounds") and n["bounds"]["x"] < 250 and n["bounds"]["width"] < 250]
    print("nodes in the rail:", len(left))
    for n in left[:40]:
        b = n["bounds"]
        print(f"  {n.get('role'):>10} | {b['x']:7.1f},{b['y']:6.1f} {b['width']:5.1f}x{b['height']:4.1f}"
              f" | {(n.get('name') or '')[:40]!r}")
    # пробуем создать пространство самым левым узлом-кнопкой у нижнего края
    cands = [n for n in left if n.get("role") in {"button", "tab", "listitem", "generic"}
             and "пр" in (n.get("name") or "").lower()]
    print("candidates:", [(c.get("name"), c.get("role")) for c in cands][:6])
finally:
    P.stop(proc)
    server.shutdown()

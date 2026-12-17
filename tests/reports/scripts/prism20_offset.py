"""Где реально лежат нижняя/правая линии засечек (PRISM-20)."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work\scripts")
sys.stdout.reconfigure(encoding="utf-8")

import prism20_live_probe as p
from auth_live_probe import Client, free_port
import subprocess, os, tempfile, time

server = p.start_server()
port = server.server_address[1]
url_a = f"http://127.0.0.1:{port}{p.PAGE_A}"
mcp = free_port()
tmp = Path(tempfile.mkdtemp(prefix="prism20off-"))
log = tmp / "stderr.log"
env = dict(os.environ, LUMEN_NO_ADBLOCK="1", LUMEN_CHROME_RECT_DEBUG="1")
exe = Path(p.REPO / "target/dev-release/lumen.exe")
proc = subprocess.Popen([str(exe), "--mcp-live-port", str(mcp), "--maximized", url_a],
                        stdout=subprocess.DEVNULL, stderr=open(log, "w", encoding="utf-8"), env=env)
try:
    c = Client(mcp, log)
    c.call("focus_window", {})
    p.wait_for(lambda: p.row_node(p.chrome_nodes(c), p.TITLE_A))
    time.sleep(1.0)
    host = p.host_rect(log)
    rows, W, H = p.capture_screen()
    org = p.client_origin()
    s = p.pick_scale(rows, W, H, host, org)
    tick = tuple(round(cc * 0.8 + 255 * 0.2) for cc in p.ws_color(exe.parent / "data"))
    x, y, w, h = host

    # нижняя горизонтальная линия bl: скан строк y в окне host.bottom±40, x 240..255
    for yy in range(int(host[1] + host[3] - 10), int(host[1] + host[3] + 60)):
        row_hits = sum(
            p.near(p.px(rows, int(org[0] + xx * s), org[1] + int(yy * s)), tick, 70)
            for xx in range(int(x + 8), int(x + 22))
        )
        if row_hits >= 8:
            print("нижняя горизонталь на CSS y =", yy, "host bottom =", y + h)
            break
    # правая вертикальная линия tr: скан колонок x
    for xx in range(int(host[0] + host[2] - 10), int(host[0] + host[2] + 60)):
        col_hits = sum(
            p.near(p.px(rows, org[0] + int(xx * s), org[1] + int(yy * s)), tick, 70)
            for yy in range(int(y + 8), int(y + 22))
        )
        if col_hits >= 8:
            print("правая вертикаль на CSS x =", xx, "host right =", x + w)
            break
finally:
    proc.terminate()
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
    server.shutdown()

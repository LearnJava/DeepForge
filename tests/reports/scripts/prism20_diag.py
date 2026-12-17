"""Диагностика PRISM-20: назначает Work и печатает цвета пикселей строки B."""
from __future__ import annotations

import sys
import ctypes
from pathlib import Path

sys.path.insert(0, r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work\scripts")
sys.stdout.reconfigure(encoding="utf-8")

import prism20_live_probe as p
from auth_live_probe import Client, free_port
import http.server, socketserver, subprocess, os, tempfile, time
from PIL import Image

server = p.start_server()
port = server.server_address[1]
url_a, url_b = f"http://127.0.0.1:{port}{p.PAGE_A}", f"http://127.0.0.1:{port}{p.PAGE_B}"
mcp = free_port()
tmp = Path(tempfile.mkdtemp(prefix="prism20dbg-"))
log = tmp / "stderr.log"
env = dict(os.environ, LUMEN_NO_ADBLOCK="1", LUMEN_CHROME_RECT_DEBUG="1")
exe = Path(p.REPO / "target/dev-release/lumen.exe")
proc = subprocess.Popen([str(exe), "--mcp-live-port", str(mcp), "--maximized", url_a],
                        stdout=subprocess.DEVNULL, stderr=open(log, "w", encoding="utf-8"), env=env)
try:
    c = Client(mcp, log)
    c.call("focus_window", {})
    p.wait_for(lambda: p.row_node(p.chrome_nodes(c), p.TITLE_B) or True)
    c.call("new_tab", {"url": url_b})
    rb = p.wait_for(lambda: p.row_node(p.chrome_nodes(c), p.TITLE_B))
    print("row B", rb["bounds"])
    host = p.host_rect(log)
    print("host", host)

    def click(node):
        b = node["bounds"]
        c.call("click", {"target": {"point": {"x": b["x"] + b["width"] / 2 - host[0],
                                              "y": b["y"] + b["height"] / 2 - host[1]}}})

    ctypes.windll.shcore.SetProcessDpiAwareness(2)
    u = ctypes.windll.user32

    class PT(ctypes.Structure):
        _fields_ = [("x", ctypes.c_long), ("y", ctypes.c_long)]

    def client_origin():
        hw = u.GetForegroundWindow()
        pt = PT(0, 0)
        u.ClientToScreen(hw, ctypes.byref(pt))
        return pt.x, pt.y

    dot = p.inside(p.row_node(p.chrome_nodes(c), p.TITLE_B), "Аккаунт вкладки")
    print("dot", dot and dot["bounds"])
    click(dot)
    row = p.wait_for(lambda: next((n for n in p.chrome_nodes(c)
                                   if (n.get("name") or "").startswith("Work")
                                   and (n.get("bounds") or {}).get("x", 9999) < 240
                                   and (n.get("bounds") or {}).get("y", 0) > 60), None), 5.0)
    print("popover row:", row and (row.get("name"), row["bounds"]))
    click(row)
    time.sleep(2.5)
    nodes = p.chrome_nodes(c)
    crumbs = [(n.get("name"), n.get("bounds")) for n in nodes
              if (n.get("name") or "") in ("Work", "Обычная") and n.get("bounds")]
    print("крошки/чипы:", crumbs)
    rb = p.row_node(nodes, p.TITLE_B)["bounds"]
    ox, oy = client_origin()
    # подбор масштаба: хост-прямоугольник должен быть белым внутри
    rows, W, H = p.capture_screen()
    s = 1.0
    for cand in (1.0, 1.25, 1.5, 1.75, 2.0):
        hx, hy = ox + host[0] * cand, oy + host[1] * cand
        pts = [(hx + 80, hy + 200), (hx + host[2] * cand * 0.6, hy + host[3] * cand * 0.5)]
        if all(p.px(rows, int(a), int(b))[0] > 230 for a, b in pts):
            s = cand
            break
    print(f"client_origin=({ox},{oy}) scale={s}")
    x0, y0, w0, h0 = rb["x"], rb["y"], rb["width"], rb["height"]
    yc = int(oy + (y0 + h0 / 2) * s)
    out = []
    for cx in range(int(x0), int(x0 + w0), 3):
        sxp = int(ox + cx * s)
        out.append(f"{cx - int(x0):>3}={'#%02X%02X%02X' % p.px(rows, sxp, yc)}")
    print("scanline row B:", " ".join(out))
    Image.frombytes("RGB", (W, H), b"".join(rows)).crop(
        (ox, oy + 40 * s, ox + 250 * s, oy + 140 * s)).save(tmp / "rail.png")
    print("rail crop:", tmp / "rail.png")
finally:
    proc.terminate()
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
    server.shutdown()

"""Диагностика засечек PRISM-20: кропы четырёх углов вьюпорта."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work\scripts")
sys.stdout.reconfigure(encoding="utf-8")

import prism20_live_probe as p
from auth_live_probe import Client, free_port
import subprocess, os, tempfile, time
from PIL import Image

server = p.start_server()
port = server.server_address[1]
url_a = f"http://127.0.0.1:{port}{p.PAGE_A}"
mcp = free_port()
tmp = Path(tempfile.mkdtemp(prefix="prism20corn-"))
log = tmp / "stderr.log"
env = dict(os.environ, LUMEN_NO_ADBLOCK="1", LUMEN_CHROME_RECT_DEBUG="1")
exe = Path(p.REPO / "target/dev-release/lumen.exe")
proc = subprocess.Popen([str(exe), "--mcp-live-port", str(mcp), "--maximized", url_a],
                        stdout=subprocess.DEVNULL, stderr=open(log, "w", encoding="utf-8"), env=env)
try:
    c = Client(mcp, log)
    c.call("focus_window", {})
    p.wait_for(lambda: p.row_node(p.chrome_nodes(c), p.TITLE_A))
    c.call("new_tab", {"url": f"http://127.0.0.1:{port}{p.PAGE_B}"})
    p.wait_for(lambda: p.row_node(p.chrome_nodes(c), p.TITLE_B))
    time.sleep(1.0)
    host = p.host_rect(log)
    rows, W, H = p.capture_screen()
    org = p.client_origin()
    s = p.pick_scale(rows, W, H, host, org)
    print("host", host, "org", org, "s", s)
    x, y, w, h = host
    ox, oy = org
    img = Image.frombytes("RGB", (W, H), b"".join(rows)).convert("RGB")
    for name, (cx, cy) in {
        "tl": (x, y), "tr": (x + w, y), "bl": (x, y + h), "br": (x + w, y + h),
    }.items():
        dx = 1 if cx <= x else -1
        dy = 1 if cy <= y else -1
        px0, py0 = int(ox + cx * s), int(oy + cy * s)
        left = px0 - 10 if dx > 0 else px0 - 40
        top = py0 - 10 if dy > 0 else py0 - 40
        box = (max(left, 0), max(top, 0), min(left + 50, W), min(top + 50, H))
        # счётчики как в пробе: по каждой линии отдельный набор пикселей
        inset = 6 * s
        bx = ox + cx * s + dx * inset
        by = oy + cy * s + dy * inset
        tick = tuple(round(c * 0.8 + 255 * 0.2) for c in p.ws_color(exe.parent / "data"))
        hits = []
        for run in ("h", "v"):
            hit = 0
            for k in range(1, 15):
                pxx = int(bx + (dx * k * s if run == "h" else 0))
                pyy = int(by + (dy * k * s if run == "v" else 0))
                c1 = p.px(rows, pxx, pyy) if 0 <= pxx < W and 0 <= pyy < H else None
                hit += bool(c1 and p.near(c1, tick, 70))
            hits.append(hit)
        print(name, "hits h/v:", hits, "tick", tick, "bx,by", int(bx), int(by))
        img.crop(box).resize(((box[2] - box[0]) * 6, (box[3] - box[1]) * 6), Image.NEAREST).save(
            tmp / f"{name}.png")
        print(name, "crop", box)
    print("dir:", tmp)
finally:
    proc.terminate()
    try:
        proc.wait(timeout=15)
    except subprocess.TimeoutExpired:
        proc.kill()
    server.shutdown()

"""Диагностика: виден ли сплит на снимке окна (`screenshot`) до и после Ctrl+\\."""
from __future__ import annotations

import base64
import io
import sys
import time
from pathlib import Path

REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work")
sys.path.insert(0, str(REPO / "scripts"))
sys.stdout.reconfigure(encoding="utf-8")

from PIL import Image  # noqa: E402
from auth_live_probe import Client  # noqa: E402
import prism19_live_probe as P  # noqa: E402


def full_shot(client: Client) -> Image.Image:
    r = client.call("take_screenshot", {})
    blob = next(c["data"] for c in (r.get("content") or []) if c.get("type") == "image")
    return Image.open(io.BytesIO(base64.b64decode(blob))).convert("RGB")


exe = REPO / "target/dev-release/lumen.exe"
server = P.start_server()
url = f"http://127.0.0.1:{server.prism_port}/"
proc, log, port = P.open_window(exe, url, Path("D:/Temp/opencode/prism19-diag-shot"))
try:
    client = Client(port, log)
    P.ready(client)
    a = full_shot(client)
    P.send_os_keys([P.VK_CONTROL, P.VK_BACKSLASH])
    time.sleep(1.5)
    b = full_shot(client)
    print("до:", a.size, "после:", b.size)
    same = a.tobytes() == b.tobytes()
    print("кадры идентичны:", same)
    if not same and a.size == b.size:
        diff = sum(1 for y in range(0, a.size[1], 8) for x in range(0, a.size[0], 8)
                   if a.getpixel((x, y)) != b.getpixel((x, y)))
        print("различающихся точек (сетка 8px):", diff)
        w = a.size[0] // 2
        print("колонка у середины до:", [a.getpixel((w + d, 100)) for d in (-1, 0, 1)])
        print("колонка у середины после:", [b.getpixel((w + d, 100)) for d in (-1, 0, 1)])
    a.save("D:/Temp/opencode/split-before.png")
    b.save("D:/Temp/opencode/split-after.png")
finally:
    P.stop(proc)
    server.shutdown()

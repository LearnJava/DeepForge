"""Диагностика PRISM-19: что доходит до живого окна —vars, display list, пиксели."""
from __future__ import annotations

import base64
import json
import sys
import time
from collections import Counter
from pathlib import Path

REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p1-work")
sys.path.insert(0, str(REPO / "scripts"))
sys.path.insert(0, str(REPO))
sys.stdout.reconfigure(encoding="utf-8")

import http.server
import socketserver
import threading

from PIL import Image
from auth_live_probe import Client, free_port
import prism19_live_probe as P

TARGET = "http://127.0.0.1:{port}/target"


def main() -> int:
    server = P.start_server()
    url = f"http://127.0.0.1:{server.prism_port}/"
    exe = Path("target/dev-release/lumen.exe").resolve()
    out = Path(".tmp/prism19")
    out.mkdir(parents=True, exist_ok=True)
    proc, log, port = P.open_window(exe, url, out / "win")
    try:
        client = Client(port, log)
        P.ready(client)
        client.call(
            "eval",
            {
                "code": "var st=document.createElement('style');"
                "st.textContent='a{--probe:#123456}';document.head.appendChild(st);1"
            },
        )
        for expr in [
            "document.title",
            "getComputedStyle(document.querySelector('a')).getPropertyValue('--lumen-link-ws')",
            "getComputedStyle(document.querySelector('a')).getPropertyValue('--probe')",
            "getComputedStyle(document.querySelector('#para')).getPropertyValue('--probe')",
            "getComputedStyle(document.body).backgroundColor",
        ]:
            raw = client.call("eval", {"code": expr})
            sc = raw.get("structuredContent") or {}
            print(f"eval {expr!r} -> {sc.get('result')!r}")
        for cmd in ["x-layout", "x-frame-stats"]:
            try:
                r = client.call(cmd, {})
                print(cmd, "->", json.dumps(r, ensure_ascii=False)[:200])
            except Exception as e:  # noqa: BLE001
                print(cmd, "не удалось:", str(e)[:120])
        img = P.screenshot(client, "#para")
        img.save(out / "para.png")
        print("shot size:", img.size)
        counts: Counter = Counter()
        for y in range(img.size[1]):
            for x in range(img.size[0]):
                counts[img.getpixel((x, y))] += 1
        print("top colours:", counts.most_common(12))
        time.sleep(0.3)
    finally:
        P.stop(proc)
        server.shutdown()
    return 0


if __name__ == "__main__":
    raise SystemExit(main())

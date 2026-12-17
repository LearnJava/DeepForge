import base64, hashlib, json, os, socket, subprocess, sys, time, urllib.request
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p3-work")
EXE = Path(os.environ.get("LUMEN_EXE", str(REPO / "target" / "dev-release" / "lumen.exe")))
CHROME = Path(os.environ["LOCALAPPDATA"]) / r"ms-playwright\chromium-1243\chrome-win64\chrome.exe"
OUT = Path(r"D:\Temp\opencode\ovf"); OUT.mkdir(exist_ok=True)
URL = sys.argv[1] if len(sys.argv) > 1 else "https://www.rbc.ru/"
PAUSE = float(sys.argv[2]) if len(sys.argv) > 2 else 8.0

PROBE = """(() => {
  const d = document.documentElement, b = document.body;
  const cs = getComputedStyle(d), bs = getComputedStyle(b);
  return JSON.stringify({
    root: [cs.overflowX, cs.overflowY], body: [bs.overflowX, bs.overflowY],
    htmlStyle: d.getAttribute('style'),
    htmlAttrs: Array.from(d.attributes).map(a => a.name + '=' + String(a.value).slice(0, 50)),
    bodyStyle: b.getAttribute('style'),
    sw: d.scrollWidth, cw: d.clientWidth, iw: innerWidth,
    sh: d.scrollHeight, ch: d.clientHeight, ih: innerHeight,
    rs: document.readyState, url: String(location.href).slice(0, 90)
  });
})()"""

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]

# ── minimal WS/Cdp (pattern: scripts/bench_chromium.py) ──
class WS:
    def __init__(self, url):
        hostport, _, path = url[5:].partition("/")
        host, _, port = hostport.partition(":")
        self.sock = socket.create_connection((host, int(port or 80)), timeout=30)
        key = base64.b64encode(os.urandom(16)).decode()
        self.sock.sendall((f"GET /{path} HTTP/1.1\r\nHost: {hostport}\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Key: {key}\r\nSec-WebSocket-Version: 13\r\n\r\n").encode())
        buf = b""
        while b"\r\n\r\n" not in buf: buf += self.sock.recv(4096)
        self._rest = buf.split(b"\r\n\r\n", 1)[1]
    def _recv(self, n):
        while len(self._rest) < n: self._rest += self.sock.recv(65536)
        out, self._rest = self._rest[:n], self._rest[n:]; return out
    def send(self, text):
        data = text.encode(); hdr = bytearray([0x81]); mask = os.urandom(4); ln = len(data)
        if ln < 126: hdr.append(0x80 | ln)
        elif ln < 65536: hdr.append(0x80 | 126); hdr += ln.to_bytes(2, "big")
        else: hdr.append(0x80 | 127); hdr += ln.to_bytes(8, "big")
        hdr += mask
        self.sock.sendall(bytes(hdr) + bytes(b ^ mask[i % 4] for i, b in enumerate(data)))
    def recv(self):
        b0, b1 = self._recv(2); ln = b1 & 0x7F
        if ln == 126: ln = int.from_bytes(self._recv(2), "big")
        elif ln == 127: ln = int.from_bytes(self._recv(8), "big")
        return (self._recv(ln) if ln else b"").decode(errors="replace")

class Cdp:
    def __init__(self, ws): self.ws = ws; self.id = 0
    def call(self, method, params=None, timeout=60):
        self.id += 1; mid = self.id
        self.ws.send(json.dumps({"id": mid, "method": method, "params": params or {}}))
        dl = time.monotonic() + timeout
        while time.monotonic() < dl:
            msg = json.loads(self.ws.recv())
            if msg.get("id") == mid:
                if "error" in msg: raise RuntimeError(f"{method}: {msg['error']}")
                return msg.get("result", {})
        raise TimeoutError(method)

def chrome_arm():
    port = free_port()
    udd = OUT / "chrome-profile"
    proc = subprocess.Popen([str(CHROME), f"--remote-debugging-port={port}",
        f"--user-data-dir={udd}", "--no-first-run", "--no-default-browser-check",
        "--no-proxy-server", "--window-size=1920,837", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    try:
        targets = None
        for _ in range(100):
            try:
                targets = json.load(urllib.request.urlopen(f"http://127.0.0.1:{port}/json", timeout=2)); break
            except Exception: time.sleep(0.2)
        page = next(t for t in targets if t["type"] == "page")
        cdp = Cdp(WS(page["webSocketDebuggerUrl"]))
        cdp.call("Page.enable")
        cdp.call("Page.navigate", {"url": URL})
        dl = time.monotonic() + 60
        while time.monotonic() < dl:
            r = cdp.call("Runtime.evaluate", {"expression": "document.readyState", "returnByValue": True})
            if r.get("result", {}).get("value") == "complete": break
            time.sleep(0.5)
        time.sleep(PAUSE)
        r = cdp.call("Runtime.evaluate", {"expression": PROBE, "returnByValue": True})
        print("CHROME:", r.get("result", {}).get("value"))
    finally:
        proc.terminate()
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired: proc.kill()

# ── Lumen MCP client (pattern: scripts/s6_os_input_probe.py) ──
def wait_token(log, timeout=30):
    dl = time.monotonic() + timeout; token = trust = None
    while time.monotonic() < dl:
        try:
            for line in open(log, encoding="utf-8", errors="replace"):
                if line.startswith("[mcp] token: "): token = line.strip()[13:]
                if line.startswith("[mcp] trust: "): trust = line.strip()[13:]
        except OSError: pass
        if token and trust: return token, trust
        time.sleep(0.1)
    raise RuntimeError("no token")

class LumenClient:
    def __init__(self, port, log):
        for _ in range(300):
            try: self.sock = socket.create_connection(("127.0.0.1", port), timeout=5); break
            except OSError: time.sleep(0.1)
        else: raise RuntimeError("port not up")
        self.sock.settimeout(120)
        self._reader = self.sock.makefile("r", encoding="utf-8", newline="\n")
        self._id = 0
        token, trust = wait_token(log)
        self._raw("initialize", {"token": token, "trust": trust})
    def _raw(self, method, params):
        self._id += 1
        self.sock.sendall((json.dumps({"jsonrpc": "2.0", "id": self._id, "method": method, "params": params}) + "\n").encode())
        line = self._reader.readline()
        if not line: raise RuntimeError("closed")
        return json.loads(line)
    def call(self, name, args):
        r = self._raw("tools/call", {"name": name, "arguments": args})
        if r.get("error"): raise RuntimeError(f"{name}: {r['error']}")
        res = r.get("result") or {}
        if res.get("isError"): raise RuntimeError(f"{name}: {res.get('content')}")
        return res
    def eval(self, code, timeout_ms=60000):
        r = self.call("eval", {"code": code, "timeout_ms": timeout_ms})
        sc = r.get("structuredContent") or {}
        raw = sc.get("result", r.get("result", r))
        for _ in range(4):
            if isinstance(raw, str):
                try: raw = json.loads(raw)
                except json.JSONDecodeError: break
            else: break
        return raw

def lumen_arm():
    port = free_port()
    log = OUT / "lumen-live.log"
    env = os.environ.copy(); env["LUMEN_NO_ADBLOCK"] = "1"; env["LUMEN_NO_SYSTEM_PROXY"] = "1"
    proc = subprocess.Popen([str(EXE), "--mcp-live-port", str(port), "--maximized", "about:blank"],
        stdout=subprocess.DEVNULL, stderr=open(log, "w", encoding="utf-8"), env=env)
    try:
        c = LumenClient(port, log)
        c.call("navigate", {"url": URL})
        c.call("wait", {"condition": "document_ready", "timeout_ms": 60000})
        time.sleep(PAUSE)
        print("LUMEN:", c.eval(PROBE))
        c.sock.close()
    finally:
        proc.terminate()
        try: proc.wait(timeout=10)
        except subprocess.TimeoutExpired: proc.kill()

if __name__ == "__main__":
    which = sys.argv[3] if len(sys.argv) > 3 else "both"
    if which in ("chrome", "both"): chrome_arm()
    if which in ("lumen", "both"): lumen_arm()

import json, os, re, socket, subprocess, sys, time
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
REPO = Path(r"D:\RustProjects\lumen-browser\.claude\worktrees\p3-work")
EXE = Path(os.environ.get("LUMEN_EXE", str(REPO / "target" / "dev-release" / "lumen.exe")))
OUT = Path(r"D:\Temp\opencode\ovf")
CASES = ["A_plain","B_body_scroll","C_body_hidden_scroll","D_html_hidden_x",
         "E_html_hidden_auto","F_body_auto","G_html_scroll_body_hidden_x",
         "H_body_hidden","I_html_auto"]
PROBE = """(() => {
  const d = document.documentElement, b = document.body;
  const cs = getComputedStyle(d), bs = getComputedStyle(b);
  return [cs.overflowX, cs.overflowY, bs.overflowX, bs.overflowY,
    d.scrollWidth, d.clientWidth, innerWidth, d.scrollHeight, d.clientHeight, innerHeight].join('|');
})()"""

def free_port():
    with socket.socket() as s:
        s.bind(("127.0.0.1", 0)); return s.getsockname()[1]

def wait_token(log, timeout=30):
    dl = time.monotonic() + timeout
    token = trust = None
    while time.monotonic() < dl:
        try:
            for line in open(log, encoding="utf-8", errors="replace"):
                if line.startswith("[mcp] token: "): token = line.strip()[13:]
                if line.startswith("[mcp] trust: "): trust = line.strip()[13:]
        except OSError: pass
        if token: return token, trust   # headless: trust не печатается
        time.sleep(0.1)
    raise RuntimeError("no token")

class Client:
    def __init__(self, port, log):
        for _ in range(200):
            try:
                self.sock = socket.create_connection(("127.0.0.1", port), timeout=5); break
            except OSError: time.sleep(0.1)
        else: raise RuntimeError("port not up")
        self.sock.settimeout(90)
        self._reader = self.sock.makefile("r", encoding="utf-8", newline="\n")
        self._id = 0
        token, trust = wait_token(log)
        params = {"token": token}
        if trust: params["trust"] = trust
        self._raw("initialize", params)
    def _raw(self, method, params):
        self._id += 1
        self.sock.sendall((json.dumps({"jsonrpc":"2.0","id":self._id,"method":method,"params":params})+"\n").encode())
        line = self._reader.readline()
        if not line: raise RuntimeError("closed")
        return json.loads(line)
    def call(self, name, args):
        r = self._raw("tools/call", {"name": name, "arguments": args})
        if r.get("error"): raise RuntimeError(f"{name}: {r['error']}")
        res = r.get("result") or {}
        if res.get("isError"): raise RuntimeError(f"{name}: {res.get('content')}")
        return res
    def eval(self, code):
        r = self.call("eval", {"code": code})
        raw = r.get("result", r)
        for _ in range(3):
            if isinstance(raw, str):
                try: raw = json.loads(raw)
                except json.JSONDecodeError: break
            else: break
        return raw

port = free_port()
log = OUT / "lumen-headless.log"
env = os.environ.copy(); env["LUMEN_NO_ADBLOCK"] = "1"
proc = subprocess.Popen([str(EXE), "--mcp-port", str(port), "about:blank"],
    stdout=subprocess.DEVNULL, stderr=open(log, "w", encoding="utf-8"), env=env)
try:
    c = Client(port, log)
    for name in CASES:
        url = "file:///" + str(OUT / (name + ".html")).replace("\\", "/")
        c.call("navigate", {"url": url})
        c.call("wait", {"condition": "document_ready", "timeout_ms": 15000})
        try:
            v = c.eval(PROBE)
            print(name, "->", v)
        except Exception as e:
            print(name, "-> ERR", str(e)[:200])
    c.sock.close()
finally:
    proc.terminate()
    try: proc.wait(timeout=10)
    except subprocess.TimeoutExpired: proc.kill()

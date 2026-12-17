import sys, time, os, subprocess, json
from pathlib import Path
sys.stdout.reconfigure(encoding="utf-8")
sys.path.insert(0, r"D:\Temp\opencode")
import live_ovf_probe as L

URL = sys.argv[1] if len(sys.argv) > 1 else "https://www.google.com/"
PAUSE = float(sys.argv[2]) if len(sys.argv) > 2 else 6.0

WIDE = """(() => {
  const d = document.documentElement;
  const cw = d.clientWidth, sx = scrollX, sy = scrollY;
  const out = [];
  for (const el of document.querySelectorAll('*')) {
    let r; try { r = el.getBoundingClientRect(); } catch(e){ continue; }
    const right = r.right + sx, w = r.width;
    if (right > cw + 2 || w > cw + 2 || el.scrollWidth > el.clientWidth + 50) {
      out.push({t: el.tagName, id: el.id || '', c: String(el.className).slice(0,45),
        right: Math.round(right), w: Math.round(w), sw: el.scrollWidth, cw: el.clientWidth,
        pos: getComputedStyle(el).position, ov: getComputedStyle(el).overflowX});
    }
  }
  out.sort((a,b)=>b.right-a.right);
  return JSON.stringify({cw, iw: innerWidth, dsw: d.scrollWidth, dsh: d.scrollHeight,
    n: out.length, top: out.slice(0,18)});
})()"""

port = L.free_port()
log = L.OUT / "lumen-google.log"
env = os.environ.copy(); env["LUMEN_NO_ADBLOCK"]="1"; env["LUMEN_NO_SYSTEM_PROXY"]="1"
proc = subprocess.Popen([str(L.EXE), "--mcp-live-port", str(port), "--maximized", "about:blank"],
    stdout=subprocess.DEVNULL, stderr=open(log,"w",encoding="utf-8"), env=env)
try:
    c = L.LumenClient(port, log)
    c.call("navigate", {"url": URL})
    try:
        c.call("wait", {"condition":"document_ready","timeout_ms":60000})
    except Exception as e:
        print("wait err:", str(e)[:150])
    time.sleep(PAUSE)
    print("STD:", c.eval(L.PROBE))
    print("WIDE:", c.eval(WIDE))
    c.sock.close()
finally:
    proc.terminate()
    try: proc.wait(timeout=10)
    except subprocess.TimeoutExpired: proc.kill()

import subprocess, sys, os, re
sys.stdout.reconfigure(encoding="utf-8")
CHROME = os.path.join(os.environ["LOCALAPPDATA"], r"ms-playwright\chromium-1243\chrome-win64\chrome.exe")
OUT = r"D:\Temp\opencode\ovf"
os.makedirs(OUT, exist_ok=True)
CASES = {
 "A_plain": "",
 "B_body_scroll": "body{overflow-y:scroll}",
 "C_body_hidden_scroll": "body{overflow-x:hidden;overflow-y:scroll}",
 "D_html_hidden_x": "html{overflow-x:hidden}",
 "E_html_hidden_auto": "html{overflow:hidden auto}",
 "F_body_auto": "body{overflow:auto}",
 "G_html_scroll_body_hidden_x": "html{overflow-y:scroll}body{overflow-x:hidden}",
 "H_body_hidden": "body{overflow:hidden}",
 "I_html_auto": "html{overflow:auto}",
}
TPL = """<!doctype html><html><head><meta charset="utf-8"><style>
html,body{{margin:0;padding:0}}
{css}
.tall{{height:5000px;background:#eee}}
.wide{{width:3000px;height:40px;background:#ddd}}
</style></head><body><div class="tall">t</div><div class="wide">w</div>
<script>
addEventListener('load', () => {{
  const d = document.documentElement, b = document.body;
  const cs = getComputedStyle(d), bs = getComputedStyle(b);
  const out = [cs.overflowX, cs.overflowY, bs.overflowX, bs.overflowY,
    d.scrollWidth, d.clientWidth, innerWidth, d.scrollHeight, d.clientHeight, innerHeight];
  const pre = document.createElement('pre'); pre.id = 'probe';
  pre.textContent = out.join('|'); b.appendChild(pre);
}});
</script></body></html>"""
for name, css in CASES.items():
    p = os.path.join(OUT, name + ".html")
    with open(p, "w", encoding="utf-8") as f:
        f.write(TPL.format(css=css))
    r = subprocess.run([CHROME, "--headless", "--disable-gpu", "--no-sandbox",
        "--window-size=1920,837", "--virtual-time-budget=4000", "--dump-dom",
        "file:///" + p.replace("\\", "/")], capture_output=True, timeout=60)
    dom = r.stdout.decode("utf-8", "replace")
    m = re.search(r'<pre id="probe">([^<]*)</pre>', dom)
    print(name, "->", m.group(1) if m else "NO PROBE " + dom[:120].replace("\n", " "))

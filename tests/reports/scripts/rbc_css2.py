import re, sys, os, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
OUT = r"D:\Temp\opencode\ovf"
html = open(r"D:\Temp\opencode\rbc.html", encoding="utf-8", errors="replace").read()
hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36"}
hrefs = re.findall(r'<link[^>]+rel=["\']?stylesheet["\']?[^>]*href="([^"]+)"', html)
texts = [("inline.html", html)]
for url in hrefs:
    name = url.split("/")[-1]
    p = os.path.join(OUT, name)
    if not os.path.exists(p):
        data = urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=25).read()
        open(p, "wb").write(data)
    texts.append((name, open(p, encoding="utf-8", errors="replace").read()))

def scan(name, css):
    # walk with brace depth; track selector stack
    depth = 0; sel_start = 0; stack = []
    i = 0; n = len(css)
    while i < n:
        c = css[i]
        if c == '{':
            sel = css[sel_start:i].strip()
            stack.append(sel)
            depth += 1
            sel_start = i + 1
        elif c == '}':
            if stack: stack.pop()
            depth -= 1
            sel_start = i + 1
        elif c == ';' and depth > 0:
            decl = css[sel_start:i]
            if 'overflow' in decl:
                ctx = " > ".join(s[-80:] for s in stack[-2:])
                print(f"{name}: [{ctx}] {decl.strip()[:160]}")
            sel_start = i + 1
        i += 1

for name, t in texts:
    scan(name, t)

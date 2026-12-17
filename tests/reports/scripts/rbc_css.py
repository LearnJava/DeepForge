import re, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
html = open(r"D:\Temp\opencode\rbc.html", encoding="utf-8", errors="replace").read()
hrefs = re.findall(r'<link[^>]+rel=["\']?stylesheet["\']?[^>]*href="([^"]+)"', html)
hdr = {"User-Agent": "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/153.0.0.0 Safari/537.36"}
for url in hrefs:
    try:
        css = urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=25).read().decode("utf-8", "replace")
    except Exception as e:
        print("FAIL", url, e); continue
    print("==", url.split("/")[-1], len(css))
    # rules whose selector mentions html/body/:root and contain overflow
    for mm in re.finditer(r"([^{}]+)\{([^}]*)\}", css):
        sel, body = mm.group(1).strip(), mm.group(2)
        if "overflow" in body and re.search(r"(^|[\s,>+~])(html|body|:root)([\s,.:{#>+~]|$)", sel):
            print("  SEL:", sel[:150])
            for d in body.split(";"):
                if "overflow" in d: print("    ", d.strip())
    # also any `overflow` shorthand on * or universal
    for mm in re.finditer(r"([^{}]+)\{([^}]*overflow[^}]*)\}", css):
        sel = mm.group(1).strip()
        if sel in ("*", "*,::before,::after", "html,body", "body,html"):
            print("  UNIV:", sel[:100], "->", mm.group(2)[:200])

import re, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
html = open(r"D:\Temp\opencode\rbc.html", encoding="utf-8", errors="replace").read()
print("html bytes:", len(html))
# inline <style> blocks with overflow
for m in re.finditer(r"<style[^>]*>(.*?)</style>", html, re.S):
    body = m.group(1)
    for mm in re.finditer(r"[^{}]*\{[^}]*overflow[^}]*\}", body):
        s = mm.group(0).strip()
        if re.search(r"(^|[\s,;{}])(html|body|:root)\b", s.split("{")[0]) or "overflow" in s:
            print("STYLE:", s[:300].replace("\n", " "))
# inline style attrs on html/body
for m in re.finditer(r"<(html|body)\b[^>]*>", html):
    print("TAG:", m.group(0)[:300])
# linked stylesheets
hrefs = re.findall(r'<link[^>]+rel=["\']?stylesheet["\']?[^>]*>', html)
print("links:", len(hrefs))
for h in hrefs[:20]:
    print("LINK:", h[:200])

import sys
sys.stdout.reconfigure(encoding="utf-8")
ls = open("assets/chrome/base/20-shell-body.html", encoding="utf-8", newline="").read().split("\n")
start = None
depth = 0
for i, l in enumerate(ls, 1):
    if "main-col" in l and "<div" in l:
        start = i
        depth = 0
    if start:
        depth += l.count("<div") - l.count("</div>")
        if depth <= 0 and i > start and "</div>" in l:
            print("main-col closes at", i)
            for j in range(i - 10, i + 3):
                print(j, ls[j - 1].rstrip()[:110])
            break

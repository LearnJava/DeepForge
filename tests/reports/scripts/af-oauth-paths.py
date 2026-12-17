import sys, re, pathlib
sys.stdout.reconfigure(encoding="utf-8")
root = pathlib.Path(r"C:\Users\konstantin\AppData\Roaming\npm\node_modules\@qwen-code\qwen-code")
hits = 0
pat = re.compile(r"""["'`][^"'`]*oauth[^"'`]*token[^"'`]*["'`]""", re.I)
for f in list(root.glob("chunks/*.js")) + list(root.glob("bundled/**/*.js")) + list(root.glob("*.js")):
    t = f.read_text(encoding="utf-8", errors="ignore")
    for m in pat.finditer(t):
        print(f.name, ">>", m.group(0)[:140])
        hits += 1
        if hits > 25:
            sys.exit(0)

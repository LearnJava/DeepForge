import os, sys, collections
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\Temp\opencode\nextera\nextera-scout"
dirs = collections.defaultdict(lambda: [0, 0])
for dp, dn, fn in os.walk(root):
    rel = os.path.relpath(dp, root)
    for f in fn:
        p = os.path.join(dp, f)
        try:
            sz = os.path.getsize(p)
        except OSError:
            sz = 0
        d = dirs[rel]
        d[0] += 1
        d[1] += sz
for rel in sorted(dirs):
    n, sz = dirs[rel]
    print(f"{n:5d} {sz/1024:9.0f}K  {rel}")
print("---- top-level files ----")
for f in sorted(os.listdir(root)):
    p = os.path.join(root, f)
    if os.path.isfile(p):
        print(f"{os.path.getsize(p):9d}  {f}")

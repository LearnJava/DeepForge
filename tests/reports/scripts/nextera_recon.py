import os, sys
out = open(r"D:\Temp\opencode\nextera_names.txt", "w", encoding="utf-8")
def p(*a):
    out.write(" ".join(str(x) for x in a) + "\n")
base = r"D:\Temp\opencode\nextera-scout\nextera-scout"
p("== TOP ==")
for f in sorted(os.listdir(base)):
    fp = os.path.join(base, f)
    p(("DIR " if os.path.isdir(fp) else "FILE"), f, os.path.getsize(fp) if os.path.isfile(fp) else len(os.listdir(fp)))
api = os.path.join(base, "api")
files = sorted(os.listdir(api))
p("== API NAMES (%d) ==" % len(files))
for f in files:
    p(f, os.path.getsize(os.path.join(api, f)))
out.close()

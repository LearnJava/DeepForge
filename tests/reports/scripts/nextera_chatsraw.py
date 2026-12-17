import os, json
out = open(r"D:\Temp\opencode\nextera_chatsraw.txt", "w", encoding="utf-8")
def p(*a): out.write(" ".join(str(x) for x in a) + "\n")
base = r"D:\Temp\opencode\nextera-scout\nextera-scout"
for d in ["chats", "raw", os.path.join("raw","previous-session")]:
    fp = os.path.join(base, d)
    if not os.path.isdir(fp):
        p("MISSING", d); continue
    p("== %s (%d) ==" % (d, len(os.listdir(fp))))
    for f in sorted(os.listdir(fp)):
        p(" ", f, os.path.getsize(os.path.join(fp,f)))
# sample one chat structure
ch = os.path.join(base,"chats")
files = sorted(os.listdir(ch))
if files:
    sample = os.path.join(ch, files[0])
    p("== SAMPLE CHAT HEAD:", files[0], "==")
    with open(sample, encoding="utf-8", errors="replace") as fh:
        txt = fh.read(1500)
    p(txt)
out.close()

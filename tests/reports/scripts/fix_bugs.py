import sys, pathlib, re
sys.stdout.reconfigure(encoding="utf-8")
p = pathlib.Path("docs/state/BUGS.md")
raw = p.read_text(encoding="utf-8", newline="")
lines = raw.split("\n")
out, skip = [], False
for ln in lines:
    if ln.startswith("<<<<<<< ") or ln == "=======" or ln.startswith(">>>>>>> "):
        continue
    out.append(ln)
p.write_text("\n".join(out), encoding="utf-8", newline="")
print("markers left:", sum(1 for l in out if l.startswith(("<<<<<<<","=======",">>>>>>>"))))
print("tail:", [l[:60] for l in out[-3:]])

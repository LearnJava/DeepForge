import json, sys
sys.stdout.reconfigure(encoding="utf-8")
def load(p):
    d = json.load(open(p, encoding="utf-8"))
    t = d["tests"]
    # tests may be list of dicts or dict keyed by id
    if isinstance(t, dict):
        return {k: v for k, v in t.items()}, d.get("summary")
    return {str(x.get("id", x.get("test"))): x for x in t}, d.get("summary")
base, bs = load(r"graphic_tests/results/20261210-221026.json")
new, ns = load(r"graphic_tests/results/20261210-225221.json")
print("base summary:", bs)
print("new  summary:", ns)
print("base n=", len(base), "new n=", len(new))
# sample one entry to see fields
k0 = next(iter(new))
print("sample fields:", list(new[k0].keys()))
def pct(e): return e.get("diff_pct", e.get("diff", e.get("pct")))
def status(e): return e.get("status", e.get("result"))
reg = []
for k, ne in new.items():
    be = base.get(k)
    if be is None: continue
    np, bp = pct(ne), pct(be)
    ns_, bs_ = status(ne), status(be)
    # regression: status worse or diff up > 2 (noise)
    if (bs_ in ("PASS","DEBTOR") and ns_ == "FAIL") or (isinstance(np,(int,float)) and isinstance(bp,(int,float)) and np > bp + 2.0):
        reg.append((k, bs_, ns_, bp, np))
print("REGRESSIONS:", len(reg))
for r in reg[:30]: print("  ", r)

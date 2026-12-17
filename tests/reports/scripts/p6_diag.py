import sys, json, os, glob, collections
sys.stdout.reconfigure(encoding="utf-8")
root = r"D:\TypescriptProjects\DeepForge"
I2 = os.path.join(root, "benchmarks", "reviews", "stage-5-i2")
BASE = os.path.join(root, "benchmarks", "baselines", "stage5-fix-i2")

def lj(p):
    out=[]
    try:
        for l in open(p,encoding="utf-8"):
            if l.strip():
                try: out.append(json.loads(l))
                except Exception: pass
    except FileNotFoundError: pass
    return out

def parse_transcript(p):
    turns=[]; idx=-1; calls=[]
    for e in lj(p):
        if e.get("type")!="message": continue
        m=e.get("data") or {}
        if m.get("role")=="assistant":
            idx+=1; turns.append({"calls":[],"results":{},"text":(m.get("content") or "")})
            for c in m.get("tool_calls") or []:
                raw=c.get("arguments") or (c.get("function") or {}).get("arguments") or "{}"
                try: a=json.loads(raw)
                except Exception: a=None
                rec={"id":c.get("id"),"name":c.get("name") or (c.get("function") or {}).get("name") or "","args":a,"raw":raw,"turn":idx}
                turns[-1]["calls"].append(rec); calls.append(rec)
        elif m.get("role")=="tool":
            cid=m.get("tool_call_id")
            if idx>=0: turns[idx]["results"][cid]=m.get("content") or ""
    return turns,calls

print("=== interventions with strategy in candidate runs ===")
for run in ["c1","c2","c3","c4","c5"]:
    for tf in sorted(glob.glob(os.path.join(I2,"traces",run,"*.trace.jsonl"))):
        for e in lj(tf):
            pl=e.get("payload") or {}
            if e.get("type") in ("loop.detected","progress.stalled") and isinstance(pl.get("controllerStrategy"),str) and pl["controllerStrategy"]:
                print(run, os.path.basename(tf), e["type"], "turn", pl.get("turn"), "type", pl.get("type"), "strat", pl.get("controllerStrategy"), "steps", pl.get("stepsWithoutProgress"))

print("\n=== failed tasks transcripts summary ===")
for run, task in [("c2","small-02"),("c3","small-02"),("c3","small-01"),("c5","hard-ext-01")]:
    ws = os.path.join(I2,"runs",f"run-{int(run[1:])}")
    turns,calls = parse_transcript(os.path.join(ws,f"{task}.transcript.jsonl"))
    print(f"\n--- {run} {task} turns={len(turns)} ---")
    for i,t in enumerate(turns):
        cs="; ".join(f"{c['name']}({str(c['args'])[:70]})" for c in t["calls"])
        print(f" T{i}: {t['text'][:80]!r} | {cs[:300]}")
    evs=lj(os.path.join(ws,f"{task}.trace.jsonl"))
    for e in evs:
        pl=e.get("payload") or {}
        if e.get("type") in ("loop.detected","progress.stalled","file.cache_hit"):
            print("  TRACE",e.get("type"),"turn",pl.get("turn"),"type",pl.get("type"),"strat",pl.get("controllerStrategy"),"blocked",pl.get("blocked"),"decision",pl.get("decision"))

print("\n=== repeated actions detail hard-lumen ===")
def repeated_actions(ws, task):
    turns,calls=parse_transcript(os.path.join(ws,f"{task}.transcript.jsonl"))
    # map result by call id
    res={}
    for t in turns:
        res.update(t["results"])
    seen=set(); reps=[]
    for c in calls:
        r=res.get(c["id"])
        if r is None: continue
        key=(c["name"], json.dumps(c["args"],sort_keys=True,ensure_ascii=False), r)
        if key in seen: reps.append((c["turn"],c["name"],str(c["args"])[:100],len(r)))
        else: seen.add(key)
    return reps
for label,ws in [("b1",os.path.join(BASE,"run-1")),("b2",os.path.join(BASE,"run-2")),("b3",os.path.join(BASE,"run-3"))]+[(f"c{i}",os.path.join(I2,"runs",f"run-{i}")) for i in range(1,6)]:
    rep=repeated_actions(ws,"hard-lumen-01")
    print(label,"count",len(rep))
    for x in rep[:6]: print("  ",x)
for label,ws in [("b1",os.path.join(BASE,"run-1")),("b2",os.path.join(BASE,"run-2")),("b3",os.path.join(BASE,"run-3"))]+[(f"c{i}",os.path.join(I2,"runs",f"run-{i}")) for i in range(1,6)]:
    rep=repeated_actions(ws,"hard-resume-01")
    print("hard-resume",label,"count",len(rep))

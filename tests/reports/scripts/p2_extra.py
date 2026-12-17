import sys, json, os, glob, re, collections
sys.stdout.reconfigure(encoding="utf-8")
ROOT=r"D:\TypescriptProjects\DeepForge"
RUNS={f"c{i}":os.path.join(ROOT,"benchmarks","reviews","stage-5","runs",f"run-{i}") for i in (1,2,3)}
REVIEWS=os.path.join(ROOT,"benchmarks","reviews","stage-5")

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
    evs=lj(p); turns=[]; idx=-1; calls=[]
    for e in evs:
        if e.get("type")!="message": continue
        m=e.get("data") or {}
        if m.get("role")=="assistant":
            idx+=1; turns.append({"calls":[],"results":{}})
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

print("=== context.compacted payloads sample / applied counts ===")
for run,ws in RUNS.items():
    applied=0; total=0; drops=collections.Counter()
    for tf in glob.glob(os.path.join(ws,"*.trace.jsonl")):
        for e in lj(tf):
            if e.get("type")=="context.compacted":
                total+=1
                pl=e.get("payload") or {}
                if pl.get("applied") is not False: applied+=1
    print(run,"context.compacted total",total)

print("\n=== per-task read/re-read and interventions ===")
for task in ("hard-ext-01","hard-resume-01","medium-02","small-01","hard-lumen-01","medium-01","medium-03","small-02","small-03"):
    for run,ws in RUNS.items():
        turns,calls=parse_transcript(os.path.join(ws,f"{task}.transcript.jsonl"))
        reads=[c for c in calls if c["name"]=="read_file" and isinstance(c["args"],dict)]
        seen=set(); rr=0; uniq=0
        for c in reads:
            p=str(c["args"].get("path","")).replace("\\","/")
            if p in seen: rr+=1
            else: seen.add(p); uniq+=1
        evs=lj(os.path.join(ws,f"{task}.trace.jsonl"))
        # count loop events and compacted applied? payload keys
        loops=[e for e in evs if e.get("type")=="loop.detected"]
        blocked=sum(1 for e in evs if e.get("type")=="tool.called" and (e.get("payload") or {}).get("blocked") is True)
        comp=[e for e in evs if e.get("type")=="context.compacted"]
        comp_keys=comp[0].get("payload",{}).keys() if comp else []
        print(f"{task:15s} {run} reads={len(reads)} unique={uniq} reread={rr} loops={len(loops)} blockedCalls={blocked} compacted={len(comp)} keys={list(comp_keys)}")

print("\n=== sample context.compacted payload ===")
seen=False
for run,ws in RUNS.items():
    for tf in glob.glob(os.path.join(ws,"*.trace.jsonl")):
        for e in lj(tf):
            if e.get("type")=="context.compacted":
                print(run, os.path.basename(tf), json.dumps(e.get("payload"),ensure_ascii=False)[:600]); seen=True; break
        if seen: break
    if seen: break

print("\n=== all blocked tool.called counts by tool ===")
for run,ws in RUNS.items():
    c=collections.Counter(); details=[]
    for tf in glob.glob(os.path.join(ws,"*.trace.jsonl")):
        task=os.path.basename(tf).replace(".trace.jsonl","")
        # maps s5-c1-task
        for e in lj(tf):
            pl=e.get("payload") or {}
            if e.get("type")=="tool.called" and pl.get("blocked") is True:
                c[pl.get("name")]+=1
                details.append((task,pl.get("turn"),pl.get("name"),pl.get("callKey")))
    print(run,dict(c),"total",sum(c.values()))
    for d in details[:20]: print("  ",d)

print("\n=== hard-ext-01 c1/c2/c3 stalled details ===")
for run,ws in RUNS.items():
    evs=lj(os.path.join(ws,"hard-ext-01.trace.jsonl"))
    res=json.load(open(os.path.join(ws,"hard-ext-01.result.json"),encoding="utf-8"))
    print(f"\n-- {run} status={res.get('status')} turns={res['metrics']['stepsToCompletion']} tokens={res['metrics']['tokens']} --")
    for e in evs:
        pl=e.get("payload") or {}
        if e.get("type")=="progress.stalled":
            print(" stalled event",json.dumps(pl,ensure_ascii=False)[:400])
        if e.get("type")=="progress.updated":
            if pl.get("progressed") or pl.get("stalled") or pl.get("turn",0) in (0,1,2,3,12,13,14,23,24):
                # print selective
                if pl.get("turn",0) in (0,1,2,3,4,5,12,13,14,23,24):
                    print(" PU",pl.get("turn"),"prog",pl.get("progressed"),"stalled",pl.get("stalled"),"steps",pl.get("stepsWithoutProgress"),"toks",pl.get("tokensWithoutProgress"),"signals",pl.get("signals"))
    pu=[e["payload"] for e in evs if e.get("type")=="progress.updated"]
    print(" last PU", json.dumps(pu[-1],ensure_ascii=False)[:300])
    # plan ops
    turns,calls=parse_transcript(os.path.join(ws,"hard-ext-01.transcript.jsonl"))
    plan_ops=[(c["turn"],c["args"]) for c in calls if c["name"]=="update_task_state" and isinstance(c["args"],dict) and c["args"].get("operation") in ("update_plan","add_failed_attempt","add_open_question")]
    print(" plan/failed/opquestions", json.dumps(plan_ops,ensure_ascii=False)[:600])

print("\n=== baseline b1 hard-lumen loop event ===")
for tf in glob.glob(os.path.join(REVIEWS,"traces","b1","*.trace.jsonl")):
    for e in lj(tf):
        if e.get("type")=="loop.detected":
            print(os.path.basename(tf), json.dumps(e,ensure_ascii=False)[:400])

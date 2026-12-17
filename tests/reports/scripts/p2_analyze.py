import sys, json, os, glob, re, statistics
sys.stdout.reconfigure(encoding="utf-8")
ROOT = r"D:\TypescriptProjects\DeepForge"
CAND = {f"c{i}": os.path.join(ROOT, "benchmarks", "reviews", "stage-5", f"runs", f"run-{i}") for i in range(1,4)}
BASE = {f"b{i}": os.path.join(ROOT, "benchmarks", "baselines", "stage5-progress-off", f"run-{i}") for i in range(1,3)}

def load_jsonl(p):
    out=[]
    try:
        with open(p, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    try: out.append(json.loads(line))
                    except Exception: pass
    except FileNotFoundError: pass
    return out

# count trace events across candidate
for label, ws in list(CAND.items()):
    total_loops=0; with_strategy=0; types={}; tasks={}
    for tf in sorted(glob.glob(os.path.join(ws, "*.trace.jsonl"))):
        task=os.path.basename(tf).replace(".trace.jsonl","")
        evs=load_jsonl(tf)
        for e in evs:
            if e.get("type")=="loop.detected":
                pl=e.get("payload") or {}
                total_loops+=1
                if isinstance(pl.get("controllerStrategy"),str) and pl.get("controllerStrategy"):
                    with_strategy+=1
                t=pl.get("type","?")
                types[t]=types.get(t,0)+1
                tasks[task]=tasks.get(task,0)+1
            if e.get("type")=="progress.stalled":
                tasks[task+"#stall"]=tasks.get(task+"#stall",0)+1
    print(label, "loop.detected", total_loops, "withStrategy", with_strategy, "types", types)
    print("  tasks", tasks)

# inspect hard-ext-01 trace events in candidate runs
for label, ws in CAND.items():
    tf=os.path.join(ws,"hard-ext-01.trace.jsonl")
    evs=load_jsonl(tf)
    print("\n===",label,"hard-ext-01 events:",len(evs),"===")
    counts={}
    for e in evs: counts[e.get("type")]=counts.get(e.get("type"),0)+1
    print(counts)
    for e in evs:
        t=e.get("type"); pl=e.get("payload") or {}
        if t in ("progress.stalled","budget.exceeded") or (t=="loop.detected" and "controllerStrategy" in pl):
            print(t, json.dumps({k:pl.get(k) for k in ("turn","type","confidence","evidence","controllerStrategy","nextAction","stepsWithoutProgress","tokensWithoutProgress","progressScore","signals") if k in pl}, ensure_ascii=False)[:400])
    # last progress.updated
    pu=[e for e in evs if e.get("type")=="progress.updated"]
    print("progress.updated count",len(pu))
    for e in pu[-4:]:
        print(" PU",json.dumps(e.get("payload"),ensure_ascii=False)[:300])
    # transcript plan ops
    tr=load_jsonl(os.path.join(ws,"hard-ext-01.transcript.jsonl"))
    print(" -- plan/update_task_state calls --")
    for ev in tr:
        if ev.get("type")!="message": continue
        m=ev.get("data") or {}
        if m.get("role")=="assistant":
            for tc in m.get("tool_calls") or []:
                nm=tc.get("name") or (tc.get("function") or {}).get("name")
                if nm=="update_task_state":
                    raw=tc.get("arguments") or (tc.get("function") or {}).get("arguments")
                    try: a=json.loads(raw)
                    except Exception: a={}
                    if a.get("operation") in ("update_plan","add_failed_attempt","add_open_question"):
                        print("  ",json.dumps(a,ensure_ascii=False)[:500])

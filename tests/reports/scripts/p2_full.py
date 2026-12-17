import sys, json, os, glob, re, statistics, collections
sys.stdout.reconfigure(encoding="utf-8")
ROOT = r"D:\TypescriptProjects\DeepForge"
BASE = r"D:\TypescriptProjects\DeepForge\benchmarks\reviews\stage-5\traces"
RUNS = {
 "c1": os.path.join(ROOT,"benchmarks","reviews","stage-5","runs","run-1"),
 "c2": os.path.join(ROOT,"benchmarks","reviews","stage-5","runs","run-2"),
 "c3": os.path.join(ROOT,"benchmarks","reviews","stage-5","runs","run-3"),
}
TEST_RE = re.compile(r"\b(npm\s+(test|run\s+test)|npx\s+(tsx\s+--test|vitest|jest)|node\s+--test|tsx\s+--test|pytest|cargo\s+test|go\s+test|vitest|jest|mocha)\b", re.I)

def lj(p):
    out=[]
    try:
        with open(p,encoding="utf-8") as f:
            for l in f:
                if l.strip():
                    try: out.append(json.loads(l))
                    except Exception: pass
    except FileNotFoundError: pass
    return out

def parse_transcript(p):
    evs=lj(p)
    turns=[]
    call_pos={}
    all_calls=[]
    idx=-1
    for ev in evs:
        if ev.get("type")!="message": continue
        m=ev.get("data") or {}
        role=m.get("role")
        if role=="assistant":
            idx+=1
            calls=m.get("tool_calls") or []
            turns.append({"calls":[],"results":{},"text":m.get("content")})
            for c in calls:
                cid=c.get("id")
                nm=c.get("name") or (c.get("function") or {}).get("name") or ""
                raw=c.get("arguments") or (c.get("function") or {}).get("arguments") or "{}"
                try: args=json.loads(raw)
                except Exception: args=None
                rec={"id":cid,"name":nm,"args":args,"raw":raw,"turn":idx}
                turns[-1]["calls"].append(rec)
                call_pos[cid]=len(all_calls)
                all_calls.append(rec)
        elif role=="tool":
            cid=m.get("tool_call_id")
            if idx>=0: turns[idx]["results"][cid]=m.get("content") or ""
    return turns, all_calls

def norm(p): return p.replace("\\","/")

def task_progress_from_transcript(turns):
    inspected={}; gen={}; diff={}; facts=set(); plan={}; tests={}
    prog=[]
    for t in turns:
        tp=False
        for c in t["calls"]:
            res=t["results"].get(c["id"])
            if res is None: continue
            a=c["args"]
            if not isinstance(a,dict): continue
            failed=res.startswith("ERROR:")
            if c["name"]=="read_file" and isinstance(a.get("path"),str):
                if failed: continue
                p=norm(a["path"]); key=str(gen.get(p,0))
                if inspected.get(p)!=key: inspected[p]=key; tp=True
            elif c["name"]=="write_file" and isinstance(a.get("path"),str) and not failed:
                p=norm(a["path"]); sig=str(hash(str(a.get("content",""))))
                if diff.get(p)!=sig:
                    diff[p]=sig; gen[p]=gen.get(p,0)+1; tp=True
            elif c["name"]=="apply_patch" and isinstance(a.get("edits"),list) and not failed:
                sig=str(hash(json.dumps(a["edits"],sort_keys=True,ensure_ascii=False)))
                for e in a["edits"]:
                    if isinstance(e,dict) and isinstance(e.get("path"),str):
                        p=norm(e["path"])
                        if diff.get(p)!=sig:
                            diff[p]=sig; gen[p]=gen.get(p,0)+1; tp=True
            elif c["name"]=="update_task_state" and not failed:
                op=a.get("operation")
                if op=="add_verified_fact":
                    k=(a.get("claim",""),a.get("evidenceId",""))
                    if k not in facts: facts.add(k); tp=True
                elif op=="update_plan" and isinstance(a.get("plan"),list):
                    for s in a["plan"]:
                        if isinstance(s,dict) and s.get("id"):
                            sid=str(s["id"]); st=str(s.get("status",""))
                            if plan.get(sid)!=st: plan[sid]=st; tp=True
            elif c["name"]=="run_command" and isinstance(a.get("command"),str) and TEST_RE.search(a["command"]):
                sig=str(hash(res[:200]))
                if tests.get(a["command"])!=sig: tests[a["command"]]=sig; tp=True
        prog.append(tp)
    return prog

def fmt_call(c):
    a=c["args"]
    if isinstance(a,dict):
        if c["name"]=="read_file": return f"read_file({a.get('path')},{a.get('offset','')},{a.get('limit','')})"
        if c["name"]=="search_text": return f"search_text({str(a.get('query'))[:35]})"
        if c["name"]=="list_files": return f"list_files({a.get('path','.')})"
        if c["name"]=="run_command": return f"run_command({str(a.get('command'))[:40]})"
        return f"{c['name']}({str(a)[:50]})"
    return f"{c['name']}({c['raw'][:40]})"

def plan_state_at(turns, turn):
    plan={}; facts=[]; fa=0; oq=0
    for t in turns:
        if t is not None:
            pass
    for ti,t in enumerate(turns):
        if ti>=turn: break
        for c in t["calls"]:
            res=t["results"].get(c["id"])
            if res is None or res.startswith("ERROR:"): continue
            a=c["args"]
            if not isinstance(a,dict): continue
            if c["name"]=="update_task_state":
                op=a.get("operation")
                if op=="update_plan" and isinstance(a.get("plan"),list):
                    plan={str(s.get("id")):str(s.get("status")) for s in a["plan"] if isinstance(s,dict) and s.get("id")}
                elif op=="add_failed_attempt": fa+=1
                elif op=="add_open_question": oq+=1
                elif op=="add_verified_fact": facts.append((a.get("claim"),a.get("evidenceId")))
    return plan, facts, fa, oq

def main():
    # build per-session data from traces dir (c1..c3) + runs transcripts
    all_rows=[]
    revisit_analysis=[]
    semantic_analysis=[]
    blocked_analysis=[]
    alternation=[]
    search_examples=[]
    intervention_strategy_counts=collections.Counter()
    intervention_by_task=collections.Counter()
    false_by_type=collections.Counter()
    total_by_type=collections.Counter()
    progress_stalled_by_task=collections.Counter()
    for run,ws in RUNS.items():
        for tf in sorted(glob.glob(os.path.join(BASE,run,"*.trace.jsonl"))):
            base=os.path.basename(tf)
            # s5-c1-hard-ext-01.trace.jsonl
            m=re.match(r"s5-\w+-(.+)\.trace\.jsonl$",base)
            task=m.group(1) if m else base
            # transcript from runs dir (same content)
            trp=os.path.join(ws,f"{task}.transcript.jsonl")
            turns, all_calls=parse_transcript(trp)
            tr_prog=task_progress_from_transcript(turns)
            evs=lj(tf)
            pu={}
            for e in evs:
                if e.get("type")=="progress.updated":
                    pl=e.get("payload") or {}
                    if isinstance(pl.get("turn"),int): pu[pl["turn"]]=pl
            w=6
            for e in evs:
                if e.get("type")=="progress.stalled":
                    pl=e.get("payload") or {}
                    if isinstance(pl.get("maxStepsWithoutProgress"),int) and pl["maxStepsWithoutProgress"]>0: w=pl["maxStepsWithoutProgress"]
            def is_prog(turn):
                if turn in pu: return bool(pu[turn].get("progressed"))
                return bool(tr_prog[turn]) if 0<=turn<len(tr_prog) else False
            def has_prog_around(t):
                return any(is_prog(k) for k in range(max(0,t-w), min(len(turns),t+w+1)))
            prev_next=None
            call_index_by_id={c["id"]:i for i,c in enumerate(all_calls)}
            # iterate events in order; loop.detected
            for e in evs:
                typ=e.get("type")
                pl=e.get("payload") or {}
                if typ=="progress.stalled" and isinstance(pl.get("controllerStrategy"),str) and pl["controllerStrategy"]:
                    progress_stalled_by_task[task]+=1
                    continue
                if typ!="loop.detected": continue
                t=pl.get("turn")
                if not isinstance(t,int): t=0
                ltype=pl.get("type") or "loop-guard"
                conf=pl.get("confidence")
                cs=pl.get("controllerStrategy")
                na=pl.get("nextAction")
                prev3=[k for k in range(max(0,t-3), t) if is_prog(k)]
                false=has_prog_around(t)
                tp="FP" if false else "TP"
                if not cs: tp="n/a"
                # next calls after event's call
                cid=pl.get("callId")
                nextcalls=[]
                start=None
                if cid in call_index_by_id:
                    start=call_index_by_id[cid]+1
                else:
                    for i,c in enumerate(all_calls):
                        if c["turn"]>=t:
                            start=i+1; break
                if start is None: start=len(all_calls)
                nextcalls=[fmt_call(c) for c in all_calls[start:start+2]]
                na_changed = bool(na) and (na != prev_next)
                if na: prev_next=na
                all_rows.append({
                    "task":task,"run":run,"turn":t,"type":ltype,"confidence":conf,
                    "prev3":",".join(map(str,prev3)) if prev3 else "none",
                    "na_changed":"yes" if na_changed else ("no" if cs else "n/a"),
                    "next": " ; ".join(nextcalls) if nextcalls else "(none)",
                    "tp":tp,"strategy":cs or "","evidence":"; ".join(pl.get("evidence") or []) if isinstance(pl.get("evidence"),list) else ""
                })
                if cs:
                    total_by_type[ltype]+=1
                    if false: false_by_type[ltype]+=1
                    intervention_strategy_counts[cs]+=1
                    intervention_by_task[task]+=1
                # per-type analysis
                if ltype=="revisit":
                    evid="; ".join(pl.get("evidence") or [])
                    mm=re.search(r"(.+?) read (\d+) time", evid)
                    path=mm.group(1) if mm else "?"
                    # check writes to path before turn, and reads count / result changes
                    writes=[]
                    reads=[]
                    for ti,tt in enumerate(turns):
                        for c in tt["calls"]:
                            res=tt["results"].get(c["id"])
                            if res is None: continue
                            a=c["args"] if isinstance(c["args"],dict) else {}
                            if c["name"]=="read_file" and str(a.get("path","")).replace("\\","/")==path:
                                reads.append((ti,a.get("offset"),a.get("limit"),res[:60]))
                            if c["name"] in ("write_file","apply_patch") and not res.startswith("ERROR:"):
                                ps=[]
                                if c["name"]=="write_file" and isinstance(a.get("path"),str): ps=[a["path"]]
                                if c["name"]=="apply_patch" and isinstance(a.get("edits"),list): ps=[x.get("path") for x in a["edits"] if isinstance(x,dict)]
                                if any(str(p).replace("\\","/")==path for p in ps): writes.append(ti)
                    changed=any(wr<=t for wr in writes) and any(wr<=t for wr in writes if len([r for r in reads if r[0]<=t])>0)
                    revisit_analysis.append((run,task,t,path,len([r for r in reads if r[0]<=t]),[wr for wr in writes if wr<=t],changed,evid))
                if ltype=="semantic":
                    evid="; ".join(pl.get("evidence") or [])
                    if "read_file" in evid and "overlapping range" in evid:
                        mm=re.search(r"read_file (.+?) repeated", evid)
                        path=mm.group(1) if mm else "?"
                        reads=[]
                        for ti,tt in enumerate(turns):
                            if ti>t: break
                            for c in tt["calls"]:
                                a=c["args"] if isinstance(c["args"],dict) else {}
                                if c["name"]=="read_file" and str(a.get("path","")).replace("\\","/")==path:
                                    reads.append((ti,a.get("offset"),a.get("limit")))
                        semantic_analysis.append((run,task,t,path,reads[-2:] if len(reads)>=2 else reads,evid))
                if not false and ltype=="search_loop":
                    search_examples.append((run,task,t,pl.get("evidence"),nextcalls))
            # blocked calls in trace
            for e in evs:
                if e.get("type")!="tool.called": continue
                pl=e.get("payload") or {}
                if pl.get("blocked") is not True: continue
                t=pl.get("turn"); cid=pl.get("callId")
                # find call args from transcript
                rec=next((c for c in all_calls if c["id"]==cid),None)
                if rec and rec["name"]=="read_file" and isinstance(rec["args"],dict):
                    blocked_analysis.append((run,task,t,rec["args"].get("path"),rec["args"].get("offset"),rec["args"].get("limit"),pl.get("callKey")))
    # output rows markdown
    out_dir=r"D:\Temp\opencode"
    def esc(v):
        return str(v).replace("|", "\\|").replace("\n", " ")
    with open(os.path.join(out_dir,"s5_rows.json"),"w",encoding="utf-8") as jf:
        json.dump(all_rows,jf,ensure_ascii=False)
    with open(os.path.join(out_dir,"s5_rows.md"),"w",encoding="utf-8") as f:
        f.write("| task | run | turn | loop type | confidence | прогресс за 3 пред. хода | nextAction изменён | след. 2 вызова | TP/FP |\n|---|---|---|---|---|---|---|---|---|\n")
        for r in all_rows:
            f.write(f"| {esc(r['task'])} | {esc(r['run'])} | {esc(r['turn'])} | {esc(r['type'])} | {esc(r['confidence'])} | {esc(r['prev3'])} | {esc(r['na_changed'])} | {esc(r['next'])} | {esc(r['tp'])} |\n")
    print("TOTAL loop.detected rows", len(all_rows), "by run", collections.Counter(r['run'] for r in all_rows))
    print("candidate rows", sum(1 for r in all_rows if r['run'] in RUNS))
    print("interventions (with strategy)", sum(intervention_strategy_counts.values()), dict(intervention_strategy_counts))
    print("intervention by task", dict(intervention_by_task))
    print("total by type", dict(total_by_type))
    print("false by type", dict(false_by_type))
    print("progress.stalled by task", dict(progress_stalled_by_task), "total", sum(progress_stalled_by_task.values()))
    print("\nREVISIT analysis:")
    for x in revisit_analysis:
        print(x)
    print("\nSEMANTIC read overlapping range:")
    for x in semantic_analysis:
        print(x)
    print("\nBLOCKED read_file calls:", len(blocked_analysis))
    for x in blocked_analysis[:30]: print(x)
    print("\nSEARCH_LOOP non-false examples (first 15):")
    for x in search_examples[:15]: print(x)

if __name__=="__main__": main()

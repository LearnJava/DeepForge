import sys, json, glob, os, re, hashlib, statistics
sys.stdout.reconfigure(encoding="utf-8")

ROOT = r"D:\TypescriptProjects\DeepForge"
SETS = {
  "b1": os.path.join(ROOT, "benchmarks", "baselines", "stage5-progress-off", "run-1"),
  "b2": os.path.join(ROOT, "benchmarks", "baselines", "stage5-progress-off", "run-2"),
  "c1": os.path.join(ROOT, "benchmarks", "reviews", "stage-5", "runs", "run-1"),
  "c2": os.path.join(ROOT, "benchmarks", "reviews", "stage-5", "runs", "run-2"),
  "c3": os.path.join(ROOT, "benchmarks", "reviews", "stage-5", "runs", "run-3"),
}
TEST_RE = re.compile(r"\b(npm\s+(test|run\s+test)|npx\s+(tsx\s+--test|vitest|jest)|node\s+--test|tsx\s+--test|pytest|cargo\s+test|go\s+test|vitest|jest|mocha)\b", re.I)

def norm_path(p):
    return p.replace("\\", "/")

def chash(s):
    return hashlib.sha1(s.encode("utf-8")).hexdigest()[:16]

def load_jsonl(path):
    out = []
    try:
        with open(path, encoding="utf-8") as f:
            for line in f:
                if line.strip():
                    try: out.append(json.loads(line))
                    except Exception: pass
    except FileNotFoundError:
        pass
    return out

def parse_args(raw):
    try:
        v = json.loads(raw)
        return v if isinstance(v, dict) else None
    except Exception:
        return None

def turn_progress(turns):
    inspected = {}
    gen = {}
    diff_files = {}
    facts = set()
    plan = {}
    tests = {}
    progressed = []
    for calls, results in turns:
        turn_prog = False
        for call in calls:
            cid = call.get("id")
            name = call.get("name") or (call.get("function") or {}).get("name") or ""
            raw = call.get("arguments") or (call.get("function") or {}).get("arguments") or "{}"
            result = results.get(cid)
            if result is None:
                continue
            args = parse_args(raw) or {}
            failed = result.startswith("ERROR:")
            if name == "read_file" and isinstance(args.get("path"), str):
                if failed: continue
                p = norm_path(args["path"])
                key = str(gen.get(p, 0))
                if inspected.get(p) != key:
                    inspected[p] = key
                    turn_prog = True
            elif name == "write_file" and isinstance(args.get("path"), str) and not failed:
                p = norm_path(args["path"])
                sig = chash(str(args.get("content", "")))
                if diff_files.get(p) != sig:
                    diff_files[p] = sig
                    gen[p] = gen.get(p, 0) + 1
                    turn_prog = True
            elif name == "apply_patch" and isinstance(args.get("edits"), list) and not failed:
                sig = chash(json.dumps(args["edits"], sort_keys=True))
                for edit in args["edits"]:
                    if isinstance(edit, dict) and isinstance(edit.get("path"), str):
                        p = norm_path(edit["path"])
                        if diff_files.get(p) != sig:
                            diff_files[p] = sig
                            gen[p] = gen.get(p, 0) + 1
                            turn_prog = True
            elif name == "update_task_state" and not failed:
                op = args.get("operation")
                if op == "add_verified_fact":
                    key = f"{args.get('claim','')}\0{args.get('evidenceId','')}"
                    if key not in facts:
                        facts.add(key); turn_prog = True
                elif op == "update_plan" and isinstance(args.get("plan"), list):
                    for step in args["plan"]:
                        if not isinstance(step, dict): continue
                        sid = str(step.get("id", ""))
                        if not sid: continue
                        st = str(step.get("status", ""))
                        if plan.get(sid) != st:
                            plan[sid] = st; turn_prog = True
            elif name == "run_command" and isinstance(args.get("command"), str) and TEST_RE.search(args["command"]):
                sig = chash(result[:200])
                if tests.get(args["command"]) != sig:
                    tests[args["command"]] = sig; turn_prog = True
        progressed.append(turn_prog)
    return progressed

def parse_transcript(path):
    events = load_jsonl(path)
    calls_by_id = {}
    turns = []  # [calls list, results dict]
    turn_idx = -1
    for ev in events:
        if ev.get("type") != "message": continue
        msg = ev.get("data") or {}
        role = msg.get("role")
        if role == "assistant":
            turn_idx += 1
            turns.append([msg.get("tool_calls") or [], {}])
        elif role == "tool":
            cid = msg.get("tool_call_id")
            if turn_idx >= 0:
                turns[turn_idx][1][cid] = msg.get("content") or ""
    return turns

def compute(ws, task):
    transcript = os.path.join(ws, f"{task}.transcript.jsonl")
    events = os.path.join(ws, f"{task}.bench-events.jsonl")
    trace = os.path.join(ws, f"{task}.trace.jsonl")
    turns = parse_transcript(transcript)
    progressed = turn_progress(turns)
    tt = load_jsonl(events)
    prompts = []
    for ev in tt:
        if ev.get("type") != "llm_response": continue
        usage = ev.get("usage") or {}
        prompts.append(usage.get("promptTokens", 0) if isinstance(usage.get("promptTokens"), (int, float)) else 0)
    n = min(len(prompts), len(progressed))
    total = sum(prompts[:n])
    nop = sum(prompts[i] for i in range(n) if not progressed[i])
    share = nop / total if total > 0 else None
    # false interventions
    w = 6
    for e in load_jsonl(trace):
        if e.get("type") == "progress.stalled":
            pl = e.get("payload") or {}
            if isinstance(pl.get("maxStepsWithoutProgress"), (int, float)) and pl["maxStepsWithoutProgress"] > 0:
                w = pl["maxStepsWithoutProgress"]
    def around(t):
        if not progressed: return False
        a = max(0, t - w); b = min(len(progressed) - 1, t + w)
        return any(progressed[i] for i in range(a, b + 1))
    interventions = []
    false = 0
    for e in load_jsonl(trace):
        pl = e.get("payload") or {}
        cs = pl.get("controllerStrategy")
        if isinstance(cs, str) and cs:
            t = pl.get("turn", 0)
            if not isinstance(t, int): t = 0
            is_false = around(t)
            if is_false: false += 1
            interventions.append((t, e.get("type"), cs, is_false))
    res_path = os.path.join(ws, f"{task}.result.json")
    old_share = None
    if os.path.exists(res_path):
        try: old_share = (json.load(open(res_path, encoding="utf-8")).get("metrics") or {}).get("noProgressTokenShare")
        except Exception: pass
    return share, false, len(turns), len(prompts), old_share, interventions

def main():
    all_rows = []
    for label, ws in SETS.items():
        tasks = sorted(set(os.path.basename(p).replace(".transcript.jsonl", "") for p in glob.glob(os.path.join(ws, "*.transcript.jsonl"))))
        for task in tasks:
            share, false, nt, np, old, ints = compute(ws, task)
            all_rows.append((label, task, share, false, nt, np, old, ints))
            print(f"{label} {task:16s} newShare={share if share is None else round(share,4)} oldShare={old if old is None else round(old,4)} false={false} ints={len(ints)} turns={nt}/{np}")
    print("\nMEAN newShare per run:")
    for label in SETS:
        vals = [r[2] for r in all_rows if r[0] == label and r[2] is not None]
        print(label, round(statistics.mean(vals), 4) if vals else None, "n=", len(vals))
    for label in ["b1","b2","c1","c2","c3"]:
        vals = [r[2] for r in all_rows if r[0] == label and r[2] is not None]
        # per-task delta etc not needed
    base = [statistics.mean([r[2] for r in all_rows if r[0] == l and r[2] is not None]) for l in ["b1","b2"]]
    cand = [statistics.mean([r[2] for r in all_rows if r[0] == l and r[2] is not None]) for l in ["c1","c2","c3"]]
    print("baseline median", statistics.median(base), "candidate median", statistics.median(cand), "delta", statistics.median(cand)-statistics.median(base), "noise", max(base)-min(base))

if __name__ == "__main__":
    main()

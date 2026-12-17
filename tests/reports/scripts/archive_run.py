import sys, os, glob, shutil, json
sys.stdout.reconfigure(encoding="utf-8")
tag, target = sys.argv[1], sys.argv[2]
traces_dir = sys.argv[3] if len(sys.argv) > 3 else ""
root = r"D:\TypescriptProjects\DeepForge"
res_dir = os.path.join(root, "benchmarks", "results")
reports = sorted(glob.glob(os.path.join(res_dir, tag + "-*.json")))
assert len(reports) >= 1, f"no report for {tag}"
report_path = reports[-1]
md_path = report_path[:-5] + ".md"
os.makedirs(target, exist_ok=True)
shutil.copy2(report_path, os.path.join(target, "report.json"))
if os.path.exists(md_path):
    shutil.copy2(md_path, os.path.join(target, "report.md"))
report = json.load(open(report_path, encoding="utf-8"))
succ = sum(1 for r in report["results"] if r["metrics"]["success"])
tokens = sum(r["metrics"]["tokens"]["in"] + r["metrics"]["tokens"]["out"] for r in report["results"])
for task in [r["taskId"] for r in report["results"]]:
    for ext in (".patch", ".transcript.jsonl", ".trace.jsonl", ".bench-events.jsonl"):
        src = os.path.join(res_dir, task + ext)
        if os.path.exists(src):
            shutil.copy2(src, os.path.join(target, os.path.basename(src)))
    if traces_dir:
        os.makedirs(traces_dir, exist_ok=True)
        src_trace = os.path.join(res_dir, task + ".trace.jsonl")
        if os.path.exists(src_trace):
            shutil.copy2(src_trace, os.path.join(traces_dir, os.path.basename(target) + "-" + task + ".trace.jsonl"))
print(f"{tag}: success={succ}/{len(report['results'])} tokens={tokens} archived={target}")
for r in report["results"]:
    m = r["metrics"]
    print(f"  {r['taskId']:15s} succ={m['success']} status={r['status']} steps={m['stepsToCompletion']} tokens={m['tokens']['in']+m['tokens']['out']} filesRead={m['filesRead']} rep={m['repeatedActions']} falseInt={m['falseInterventions']}")

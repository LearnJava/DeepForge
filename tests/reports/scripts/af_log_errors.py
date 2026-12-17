import json, sys
sys.stdout.reconfigure(encoding="utf-8")
path = r"\\wsl.localhost\Ubuntu\root\agentforge\server.log"
rows = []
for line in open(path, encoding="utf-8"):
    line = line.strip()
    if not line:
        continue
    try:
        d = json.loads(line)
    except json.JSONDecodeError:
        continue
    if d.get("level") in ("ERROR", "WARN") and "поиск по памяти" not in d.get("msg", ""):
        rows.append(d)
print(f"ERROR/WARN without embedding spam: {len(rows)}")
for d in rows:
    err = str(d.get("err", d.get("reason", "")))[:500]
    extra = {k: v for k, v in d.items() if k not in ("time", "level", "msg", "err", "reason", "service", "component", "warning")}
    print(d["time"][11:19], d["level"], d["msg"], "|", err, "|", json.dumps(extra, ensure_ascii=False)[:250])

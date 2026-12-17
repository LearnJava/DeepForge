import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://127.0.0.1:8080/api/v1"
TOKEN = open(r"D:\GoProjects\agentforge\admin.token", encoding="utf-8").read().strip()

def req(method, path):
    r = urllib.request.Request(BASE + path, method=method,
                               headers={"Authorization": "Bearer " + TOKEN})
    with urllib.request.urlopen(r, timeout=30) as resp:
        return json.loads(resp.read().decode("utf-8"))

def items(resp):
    return resp["items"] if isinstance(resp, dict) else resp

def paged(path):
    out, offset = [], 0
    while True:
        resp = req("GET", f"{path}?limit=100&offset={offset}")
        batch = items(resp)
        out += batch
        total = resp.get("total", len(out)) if isinstance(resp, dict) else len(out)
        offset += len(batch)
        if not batch or offset >= total:
            return out

agents = paged("/agents")
live, terminated, failed = [], [], []
for a in agents:
    for s in paged(f"/agents/{a['id']}/sessions"):
        if s["status"] in ("stopped", "terminating"):
            continue
        live.append((s["id"], s["status"], a.get("name", a["id"])))
        try:
            req("POST", f"/sessions/{s['id']}/terminate")
            terminated.append(s["id"])
        except urllib.error.HTTPError as e:
            failed.append((s["id"], e.code, e.read().decode("utf-8", "replace")[:200]))

print(f"агентов: {len(agents)}, живых сессий: {len(live)}")
for sid, st, name in live:
    print(f"  {st:12} {name} {sid}")
print(f"terminate отправлен: {len(terminated)}, ошибок: {len(failed)}")
for f in failed:
    print("  FAIL", f)

# -*- coding: utf-8 -*-
# Аудит запусков тимлида по живой базе AgentForge: частота и лишние запуски.
import csv, io, json, subprocess, sys
from collections import Counter, defaultdict

sys.stdout.reconfigure(encoding="utf-8")

def q(sql):
    r = subprocess.run(
        ["wsl", "-d", "Ubuntu", "-u", "root", "--", "docker", "exec",
         "agentforge-postgres-1", "psql", "-U", "agentforge", "-d", "agentforge",
         "--csv", "-c", sql],
        capture_output=True, timeout=60)
    text = r.stdout.decode("utf-8", errors="replace")
    if r.returncode != 0:
        raise RuntimeError(r.stderr.decode("utf-8", errors="replace")[:300])
    return list(csv.DictReader(io.StringIO(text)))

def j(s):
    try: return json.loads(s) if s else {}
    except Exception: return {}

# 1. Окно наблюдения и все причины завершения сессий
span = q("SELECT min(created_at), max(created_at) FROM events WHERE type IN ('ORCHESTRATOR_TRIAGE_STARTED','ORCHESTRATOR_TEAMLEAD_STARTED')")[0]
print("Окно запусков тимлида:", span["min"], "->", span["max"])
print("Причины остановки сессий:", dict(Counter(r["reason"] for r in q("SELECT coalesce(reason,'') AS reason FROM agent_sessions WHERE status='stopped'"))))

# 2. Каждый разбор: попытки на момент разбора, причина падения, исход сессии разбора
triages = q("""
SELECT e.created_at, e.aggregate_id AS task_id, e.payload, t.title, t.retry_policy, t.status
FROM events e JOIN tasks t ON t.id = e.aggregate_id
WHERE e.type='ORCHESTRATOR_TRIAGE_STARTED' ORDER BY e.created_at""")
print("\n=== РАЗБОРЫ (triage): %d ===" % len(triages))
per_task = defaultdict(list)
for tr in triages:
    tid, ts = tr["task_id"], tr["created_at"]
    per_task[tid].append(tr)
    att = int(q(f"SELECT count(*) c FROM task_assignments WHERE task_id='{tid}' AND assigned_at <= '{ts}'")[0]["c"])
    pol = j(tr["retry_policy"]); mx = pol.get("max_attempts") or 2
    last = q(f"SELECT status, coalesce(reason,'') r FROM agent_sessions WHERE task_id='{tid}' AND created_at <= '{ts}' ORDER BY created_at DESC LIMIT 1")
    reason = last[0]["r"] if last else "?"
    sid = j(tr["payload"]).get("session_id", "")
    own = q(f"SELECT status, coalesce(reason,'') r FROM agent_sessions WHERE id='{sid}'") if sid else []
    own_s = (own[0]["status"] + "/" + own[0]["r"]) if own else "?"
    left = mx - att
    verdict = "ЛИШНИЙ (инфра-сбой, попытки ещё есть)" if reason == "resume_failed" and left > 0 else \
              "параллельный (рабочий сбой, попытки есть)" if left > 0 else "нужный (попытки исчерпаны)"
    print(f"{ts[:19]} | {tr['title'][:38]:38} | выдачи {att}/{mx} | падение: {reason or '-':16} | сессия разбора: {own_s:22} | {verdict}")

print("\nПовторные разборы одной задачи:")
for tid, trs in per_task.items():
    if len(trs) > 1:
        re = q(f"SELECT count(*) c FROM task_assignments WHERE task_id='{tid}' AND assigned_at > '{trs[0]['created_at']}'")[0]["c"]
        print(f"  {trs[0]['title'][:40]}: разборов {len(trs)}, новых выдач после первого разбора: {re}")

# 3. Запуски на эпики (декомпозиция): сколько раз, есть ли дети сейчас
leads = q("""
SELECT e.created_at, e.aggregate_id AS epic_id, e.payload, t.title, t.status
FROM events e JOIN tasks t ON t.id = e.aggregate_id
WHERE e.type='ORCHESTRATOR_TEAMLEAD_STARTED' ORDER BY e.created_at""")
print("\n=== ДЕКОМПОЗИЦИЯ (teamlead на эпик): %d ===" % len(leads))
per_epic = defaultdict(list)
for l in leads:
    per_epic[l["epic_id"]].append(l)
for eid, ls in per_epic.items():
    kids = q(f"SELECT count(*) c FROM tasks WHERE parent_task_id='{eid}'")[0]["c"]
    sess = q(f"SELECT status, coalesce(reason,'') r FROM agent_sessions WHERE task_id='{eid}' ORDER BY created_at")
    ss = ", ".join(s["status"] + "/" + (s["r"] or "-") for s in sess)
    print(f"  {ls[0]['title'][:40]:40} | запусков {len(ls)} | детей сейчас {kids} | статус эпика {ls[0]['status']} | сессии: {ss}")

# 4. Итоги сессий самого тимлида и что он успел сделать
print("\n=== СЕССИИ ТИМЛИДА ===")
rows = q("""
SELECT s.status, coalesce(s.reason,'') r, count(*) c FROM agent_sessions s
JOIN agents a ON a.id = s.agent_id WHERE a.role='teamlead' GROUP BY 1,2 ORDER BY c DESC""")
for r in rows: print(f"  {r['status']}/{r['r'] or '-'}: {r['c']}")
acts = q("""
SELECT e.type, count(*) c FROM events e
WHERE e.type IN ('TASK_CREATED','TASK_CANCELLED','TASK_DEPENDENCY_ADDED','TASK_DEPENDENCY_REMOVED')
GROUP BY 1 ORDER BY c DESC""")
print("  Действия по декомпозиции за всё время:", {r["type"]: r["c"] for r in acts})

# 5. GAVE_UP и повторы для контекста
print("\n=== GAVE_UP / RETRIED ===")
for r in q("SELECT created_at, type, payload FROM events WHERE type IN ('ORCHESTRATOR_GAVE_UP','ORCHESTRATOR_RETRIED') ORDER BY created_at"):
    p = j(r["payload"])
    print(f"  {r['created_at'][:19]} {r['type']:26} {p.get('title','?')[:40]} attempts={p.get('attempts','?')}")

import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")

BASE = "http://127.0.0.1:8080"
token = open(r"D:\GoProjects\agentforge\admin.token", encoding="utf-8").read().strip()
S_STOP = "e89d2cc1-6fa4-4d3c-a45c-be22206b85b1"

def get(path):
    req = urllib.request.Request(BASE + path, headers={"Authorization": "Bearer " + token})
    try:
        with urllib.request.urlopen(req, timeout=15) as r:
            return json.loads(r.read().decode("utf-8"))
    except urllib.error.HTTPError as e:
        return {"_http_error": e.code, "_body": e.read().decode("utf-8", "replace")[:200]}
    except Exception as e:
        return {"_error": str(e)}

NOISE = {"CREDENTIAL_UPDATED", "PROVIDER_HEALTH_CHANGED", "USAGE_RECORDED"}
ev = get("/api/v1/events?after=90&limit=500")
items = ev.get("items", [])
print(f"journal events after id 90: {len(items)}")
for e in items:
    t = e.get("type", "")
    if t in NOISE or t.endswith(".frame"):
        continue
    print(json.dumps({k: e.get(k) for k in ("id", "type", "created_at", "payload")}, ensure_ascii=False)[:600])

# binary search tail seq of stopped session events
def window(after):
    r = get(f"/api/v1/sessions/{S_STOP}/events?after_seq={after}&limit=500")
    return r.get("items", r if isinstance(r, list) else [])

lo, hi = 0, 1
while window(hi):
    lo = hi
    hi *= 4
    if hi > 10_000_000:
        break
while lo + 1 < hi:
    mid = (lo + hi) // 2
    if window(mid):
        lo = mid
    else:
        hi = mid
tail = window(max(0, lo - 400))
print(f"\nstopped session tail events: {len(tail)} (tail seq ~{lo})")
interesting = [e for e in tail if not (e.get("type", "").endswith(".frame") and e.get("payload", {}).get("subtype") == "thinking_tokens")]
for e in interesting[-12:]:
    print(json.dumps(e, ensure_ascii=False)[:900])

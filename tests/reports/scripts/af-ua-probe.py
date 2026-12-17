import sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
URL = "https://chat.qwen.ai/api/v1/oauth2/token"
for ua in [None, "node", "qwen-code", "Mozilla/5.0 (Windows NT 10.0; Win64; x64)"]:
    h = {"Accept": "application/json"}
    if ua: h["User-Agent"] = ua
    try:
        with urllib.request.urlopen(urllib.request.Request(URL, headers=h), timeout=20) as r:
            print(repr(ua), "->", r.status, r.read()[:80])
    except urllib.error.HTTPError as e:
        b = e.read()
        print(repr(ua), "->", e.code, "allow:", e.headers.get("Allow"), b[:80])
    except Exception as e:
        print(repr(ua), "-> err", repr(e))

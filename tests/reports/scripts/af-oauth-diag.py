#!/usr/bin/env python3
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")

class NoRedirect(urllib.request.HTTPRedirectHandler):
    def redirect_request(self, req, fp, code, msg, headers, newurl):
        print("  redirect", code, "->", newurl)
        return None

# GET does not consume the refresh token; 405 Allow header tells allowed methods.
for base in ["https://chat.qwen.ai", "https://auth.qwen.ai"]:
    url = base + "/api/v1/oauth2/token"
    print("== GET", url)
    op = urllib.request.build_opener(NoRedirect)
    try:
        with op.open(urllib.request.Request(url), timeout=30) as r:
            print("  status", r.status, "allow:", r.headers.get("Allow"))
    except urllib.error.HTTPError as e:
        print("  HTTP", e.code, "allow:", e.headers.get("Allow"),
              "location:", e.headers.get("Location"), "body:", e.read().decode()[:160])
    except Exception as e:
        print("  err", repr(e))

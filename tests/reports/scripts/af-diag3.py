#!/usr/bin/env python3
import json, sys, urllib.request
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
def get(path):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, headers={"Authorization": "Bearer " + ADMIN})
    with urllib.request.urlopen(req, timeout=30) as r:
        return r.read().decode()
print("== epic full ==")
print(get("/api/v1/tasks/3ef5f45b-3fa4-43e3-afb7-42650a7ea3ce")[:1500])
print("== events raw (first 600) ==")
print(get("/api/v1/events?after=0&limit=5")[:600])

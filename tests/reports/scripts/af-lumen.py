#!/usr/bin/env python3
"""Проект lumen-browser в AgentForge: проект + эпик с репозиторием GitHub."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
SERVER = "http://127.0.0.1:8080"
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()

def api(method, path, body=None):
    req = urllib.request.Request(SERVER + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:400]}")
        raise

projects = api("GET", "/api/v1/projects")
plist = projects.get("items", projects if isinstance(projects, list) else [])
proj = next((p for p in plist if p.get("slug") == "lumen-browser"), None)
if not proj:
    proj = api("POST", "/api/v1/projects", {
        "name": "lumen-browser", "slug": "lumen-browser",
        "description": "Браузер Lumen (Rust). Перенесён с D:\\RustProjects\\lumen-browser для продолжения разработки."})
print("project:", proj["id"])

epics = api("GET", f"/api/v1/projects/{proj['id']}/tasks?kind=epic")
elist = epics.get("items", epics if isinstance(epics, list) else [])
epic = next((e for e in elist if e.get("title") == "Разработка lumen-browser"), None)
if not epic:
    epic = api("POST", f"/api/v1/projects/{proj['id']}/epics", {
        "title": "Разработка lumen-browser",
        "goal": "Продолжение разработки браузера Lumen (Rust, workspace crates/). "
                "Конкретные цели формуруются в историях эпика; базовая ветка main, "
                "конвенции репозитория — docs/how-to-work/conventions.md, пины тулчейна — rust-toolchain.toml.",
        "workspace": {"repo": "git@github.com:LearnJava/lumen-browser.git", "branch": "main"}})
print("epic:", epic["id"], "status:", epic.get("status"))
json.dump({"project_id": proj["id"], "epic_id": epic["id"]},
          open("/root/agentforge-dev/lumen.json", "w", encoding="utf-8"))
print("LUMEN_OK")

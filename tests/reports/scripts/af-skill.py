#!/usr/bin/env python3
"""Навык read-narrow: загрузка в каталог + включение для проекта agentforge."""
import json, sys, urllib.request, urllib.error
sys.stdout.reconfigure(encoding="utf-8")
ADMIN = open("/root/agentforge/admin.token", encoding="utf-8").read().strip()
PROJ = json.load(open("/root/agentforge-dev/agentforge-project.json", encoding="utf-8"))["project_id"]

CONTENT = """---
name: read-narrow
description: Экономия контекста и токенов при чтении файлов, поиске и выводах команд. Применяй всегда при работе с файлами репозитория.
version: "1.0.0"
---

# Читай узко

- Контекст и токены — дефицитный общий ресурс: трать их осознанно.
- Ищи символ grep'ом или читай диапазон offset/limit; не выгружай файл целиком,
  если вопрос решает часть.
- Не перечитывай файл, который только что правил: Edit/Write уже подтвердил
  изменение.
- Большой вывод команды обрезай до сути (head/tail/grep по итогу), не тащи
  в контекст целиком.
"""

def api(method, path, body=None):
    req = urllib.request.Request("http://127.0.0.1:8080" + path, method=method,
        data=json.dumps(body).encode() if body is not None else None,
        headers={"Authorization": "Bearer " + ADMIN, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            return json.loads(r.read().decode() or "{}")
    except urllib.error.HTTPError as e:
        print(f"HTTP {e.code} {method} {path}: {e.read().decode()[:300]}")
        raise

s = api("POST", "/api/v1/skills", {"content": CONTENT})
print("skill:", json.dumps(s, ensure_ascii=False)[:200])
d = api("PUT", f"/api/v1/projects/{PROJ}/skills/read-narrow", {"enabled": True})
print("project skill:", json.dumps(d, ensure_ascii=False)[:250])
print("SKILL_OK")

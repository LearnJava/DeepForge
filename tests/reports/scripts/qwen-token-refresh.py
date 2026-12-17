#!/usr/bin/env python3
"""Один цикл: обновить access-токен подписки qwen (если истекает) и положить его в аккаунт шлюза.

Подписка qwen.ai живёт 15 минут; шлюз хранит ключ статично. Таймер systemd зовёт этот
скрипт каждые 10 минут. Единственный владелец refresh_token — этот скрипт: qwen CLI
работает через шлюз в режиме OpenAI-ключа и подписку не трогает.
"""
import json, os, sys, time, urllib.request, urllib.error, urllib.parse

sys.stdout.reconfigure(encoding="utf-8")
DEV = "/root/agentforge-dev"
ROOT = "/root/agentforge"
QWEN_CREDS = "/mnt/c/Users/konstantin/.qwen/subscription_credentials.json"
OAUTH_TOKEN_URL = "https://chat.qwen.ai/api/v1/oauth2/token"
OAUTH_CLIENT_ID = "f0304373b74a44d2b584a3fb70ca9e56"
REFRESH_AHEAD_MS = 8 * 60 * 1000  # обновляем, когда осталось меньше 8 минут


def log(msg):
    line = time.strftime("%Y-%m-%d %H:%M:%S ") + msg
    print(line)
    p = f"{DEV}/refresh.log"
    if os.path.exists(p) and os.path.getsize(p) > 1_000_000:
        os.replace(p, p + ".1")
    with open(p, "a", encoding="utf-8") as f:
        f.write(line + "\n")


def main():
    cfg = json.load(open(f"{DEV}/catalog.json", encoding="utf-8"))
    admin = open(f"{ROOT}/admin.token", encoding="utf-8").read().strip()
    d = json.load(open(QWEN_CREDS, encoding="utf-8"))
    t = d["tokens"]
    left = t.get("expiresAt", 0) - time.time() * 1000
    if left > REFRESH_AHEAD_MS:
        log(f"token fresh, {int(left / 60000)} min left")
        return
    body = urllib.parse.urlencode({
        "grant_type": "refresh_token",
        "refresh_token": t["refresh_token"],
        "client_id": OAUTH_CLIENT_ID}).encode()
    req = urllib.request.Request(OAUTH_TOKEN_URL, data=body,
        headers={"Content-Type": "application/x-www-form-urlencoded", "Accept": "application/json"})
    try:
        with urllib.request.urlopen(req, timeout=30) as r:
            nd = json.loads(r.read().decode())
    except urllib.error.HTTPError as e:
        log(f"refresh failed HTTP {e.code}: {e.read().decode()[:200]} — при 400/401 нужен /auth в qwen CLI")
        sys.exit(1)
    t["access_token"] = nd["access_token"]
    if nd.get("refresh_token"):
        t["refresh_token"] = nd["refresh_token"]
    t["expires_in"] = nd.get("expires_in", 900)
    t["expiresAt"] = int(time.time() * 1000) + t["expires_in"] * 1000
    tmp = QWEN_CREDS + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(d, f, ensure_ascii=False, indent=2)
    os.replace(tmp, QWEN_CREDS)
    patch = urllib.request.Request(
        f"http://127.0.0.1:8080/api/v1/credentials/{cfg['credential_id']}",
        method="PATCH", data=json.dumps({"secret": t["access_token"], "state": "active"}).encode(),
        headers={"Authorization": "Bearer " + admin, "Content-Type": "application/json"})
    try:
        with urllib.request.urlopen(patch, timeout=30) as r:
            r.read()
    except urllib.error.HTTPError as e:
        log(f"credential PATCH failed HTTP {e.code}: {e.read().decode()[:200]}")
        sys.exit(1)
    except urllib.error.URLError as e:
        log(f"server unreachable: {e} — токен обновлён локально, повтор через 10 мин")
        sys.exit(1)
    log("token refreshed and pushed to gateway credential")


if __name__ == "__main__":
    main()

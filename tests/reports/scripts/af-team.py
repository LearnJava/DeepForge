#!/usr/bin/env python3
"""Проект agentforge: эпик переноса правил Nextera + стартовая команда агентов."""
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
proj = next((p for p in plist if p.get("slug") == "agentforge"), None)
if not proj:
    proj = api("POST", "/api/v1/projects", {
        "name": "AgentForge", "slug": "agentforge",
        "description": "Само-разработка платформы: перенос практик из исследований Nextera."})
print("project:", proj["id"])

GOAL = """Перенять проверенные правила из исследований платформы Nextera во встроенные скиллы AgentForge (каталог skills/ репозитория). Материалы-источники лежат ВНЕ репозитория, читать по абсолютным путям WSL: /mnt/d/Temp/opencode/nextera-scout/nextera-scout/.

Четыре направления (каждое — отдельная история или задача типа docs):

1. Эпистемика приёмки. Источник: skills/role/nextera-dev-accept.md. Цель: skills/roles/reviewer.md, skills/roles/qa.md, skills/roles/auditor.md и skills/library/reviewer-ack/SKILL.md. Перенять: ACK только по точному хэшу коммита (fetch до rev-parse); смена предмета проверки инвалидирует прежний ACK; «пустота обязана быть отличима от слепоты» — нулевой результат требует контрольного замера на заведомо непустом; mock-зелень не доказывает схему — сверка с живой БД; числа только со знаменателем и временем; автор, проверяющий себя, — не независимость; находка = BLOCK с конкретным фиксом, мелочи — неблокирующие; расхождение с ожиданием — находка, а не повод переформулировать критерий.

2. Аудит фактов тимлида. Источник: skills/role/epic-drive.md. Цель: skills/roles/teamlead.md и skills/library/teamlead-decompose/SKILL.md. Перенять: таблица «статус → обязательный факт → чем снимается» (в работе = ветка/коммит на remote через git ls-remote; ревью = ACK по хэшу; закрыто = done задачи); позиция карточки — утверждение, не факт; отчёт из 4 разделов (Проверено / Сдвинулось-только-с-артефактом / Расхождение / Вопрос-адресно); порог «застряла» параметром и печатать его числом; автопауза эпика, упёршегося в чужое решение, с объявлением «чего ждём и от кого».

3. Анти-паттерны поведения и канон разработчика. Источник: agents/claude-md_abc-arb-developer.md (разделы 0, 1, 4, 9 и role_canon). Цель: skills/platform/rules.md и skills/roles/developer.md. Перенять: иерархия platform > role > custom, custom не может ослаблять правила платформы; ответ в разговоре — не канон (называть источник, при расхождении сказать, не выбирать молча); свои записи/память — недоверенный источник; свой сбой не объясняй предполагаемой причиной — назови симптом и что проверил; NO FALLBACKS; перед новым механизмом — поиск существующего; минимальный дифф (не рефакторить соседнее, смежный баг → отдельная задача); коммит без зелёных тестов не выкладывать; блокер сразу с конкретикой; формат отчёта: hash + цифры тестов + scope дифа; pre-flight массовых операций (один → предупредить → контекст сохранён → откат готов); отказ сервера не обходить.

4. Исходящий фильтр секретов и дисциплина исследования. Источник: skills/role/web-research.md и skills/role/hypothesis-analysis.md. Цель: skills/roles/researcher.md и skills/platform/untrusted-data.md (дополнить исходящим направлением, существующие правила входящей инъекции не ослаблять). Перенять: запрет отправлять наружу внутренние данные (имена хостов, ID, ключи, клиентские названия) в поисковых запросах; приоритет источников (вендор → СМИ → форумы-как-сигнал); важные факты — двумя независимыми источниками; шаблон «факт / URL / дата / надёжность»; гипотеза = «если X, то метрика Y, потому что механизм Z», не выдумывать цифры эффекта, домыслы помечать [допущение].

Ограничения: менять ТОЛЬКО markdown в skills/ (и при необходимости шаблоны skills/templates/), Go-код не трогать. Формулировки адаптировать под нашу архитектуру (Go+PostgreSQL, worktree на задачу, Platform MCP, шлюз моделей); НЕ переносить чужую инфраструктуру (Zulip, Outline, tmux, SQLite) и не противоречить существующим правилам skills/platform. Стиль — как в существующих скиллах (русский, императив, кратко).

DoD каждой задачи: правила добавлены в указанные файлы; make test и make lint зелёные (команда проверки: make test lint); существующие правила не удалены и не ослаблены; диф минимальный.
"""

epics = api("GET", f"/api/v1/projects/{proj['id']}/tasks?kind=epic")
elist = epics.get("items", epics if isinstance(epics, list) else [])
epic = next((e for e in elist if e.get("title") == "Правила Nextera в скиллах платформы"), None)
if not epic:
    epic = api("POST", f"/api/v1/projects/{proj['id']}/epics", {
        "title": "Правила Nextera в скиллах платформы",
        "goal": GOAL,
        "workspace": {"repo": "/root/repos/agentforge.git", "branch": "main"}})
print("epic:", epic["id"], "status:", epic.get("status"))

agents = api("GET", f"/api/v1/agents?project_id={proj['id']}")
alist = agents.get("items", agents if isinstance(agents, list) else [])
have = {a.get("name") for a in alist}
for name, tpl in [("Тимлид", "teamlead"), ("Разработчик", "developer-1"),
                  ("Ревьюер", "reviewer"), ("QA", "qa")]:
    if name in have:
        print("agent exists:", name)
        continue
    a = api("POST", f"/api/v1/projects/{proj['id']}/agents", {"name": name, "template_code": tpl})
    print("agent:", name, a["id"], "role:", a.get("role"))

json.dump({"project_id": proj["id"], "epic_id": epic["id"]},
          open("/root/agentforge-dev/agentforge-project.json", "w", encoding="utf-8"))
print("TEAM_OK")

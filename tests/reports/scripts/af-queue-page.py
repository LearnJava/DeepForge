import json
import sys
import urllib.request

sys.stdout.reconfigure(encoding="utf-8")
BASE = "http://127.0.0.1:8080/api/v1"
TOKEN = open(r"D:\GoProjects\agentforge\admin.token", encoding="utf-8").read().strip()
PROJECT = "a45322cf-3953-4178-8cc9-e8f394aeae95"
EPIC = "bfd29a49-7bd6-4a44-8681-9f418cbf8c5f"
STORY_CHAT = "5c577574-2891-4c6a-a19b-116684f71bb9"
TASK_REVIEWED = "ecebe427-f147-4aff-8fca-3a432db1fdf9"
CHAT = "7616ad51-4da9-4c67-8ca7-b65e153453f3"
TEAMLEAD = "41558129-14c9-4a43-94e6-033ac3ba2230"


def call(method, path, body=None):
    req = urllib.request.Request(
        BASE + path,
        data=json.dumps(body).encode("utf-8") if body is not None else None,
        method=method,
        headers={"Authorization": "Bearer " + TOKEN, "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        raw = r.read()
        return json.loads(raw) if raw else None


# 1. Продвинуть ревью: подтвердить зависимую проверку задачи каркаса.
q = call("GET", f"/tasks/{TASK_REVIEWED}/quality")
step = next(s for s in q["steps"] if s["step"] == "review" and s.get("needs_confirmation"))
call("POST", f"/tasks/{TASK_REVIEWED}/evidence/{step['last']['id']}/confirm")
t = call("GET", f"/tasks/{TASK_REVIEWED}")
print("review confirmed, task:", t["status"])

# 2. Задача страницы действий оператора — в очередь эпика нового дизайна.
tasks = call("GET", f"/projects/{PROJECT}/tasks?limit=60")["items"]
approvals_chat = next(x["id"] for x in tasks if x["title"].startswith("Одобрения в чате"))
body = {
    "title": "Страница действий оператора: всё, что система ждёт от человека, в одном месте",
    "task_type": "code",
    "goal": (
        "Одна страница оператора, собирающая по ВСЕМ проектам всё, что ждёт человека: ожидающие одобрения и эскалации, "
        "зависимые проверки конвейера качества без подтверждения, сессии suspended/blocked, ждущие возобновления или остановки. "
        "Действия — прямо в карточках, без перехода на другие страницы; пустое состояние «система ничего не ждёт»; "
        "счётчик ожидающего в навигации AppShell и в колонке проектов нового рабочего пространства."
    ),
    "context": (
        "Сейчас действия размазаны: ApprovalsPage (компонент PendingCard с Одобрить/Отклонить), TaskPage (компонент ConfirmCheck "
        "и confirmEvidence API), SessionPage (resume/terminate). Все API уже есть: listProjects, listApprovals(project,'pending'), "
        "listAgents + listAgentSessions (фильтр suspended/blocked), listTasks(status review/test) + getTaskQuality "
        "(steps.needs_confirmation) — новые эндпоинты не нужны. Дизайн делать с учётом эпика bfd29a49 «Рабочее пространство проекта» "
        "и макетов docs/design/project-workspace.html и docs/design/reference-workspace.html: в новом рабочем пространстве страница "
        "становится зоной действий оператора (одобрения в чате — соседняя задача эпика, её карточки переиспользовать); "
        "до завершения эпика — отдельный маршрут AppShell. Реактивность через useEvents (APPROVAL_*, SESSION_*, TASK_*, REVIEW_*). "
        "Зависимости задачи держат её в очереди до готовности чата и одобрений в чате."
    ),
    "constraints": [
        "Менять только web/ (React 19 + TS + shadcn/Tailwind v4); Go и openapi.yaml не трогать; не хватает API — task_block с вопросом оператору.",
        "Статусы/роли/kinds — enum из docs/api/openapi.yaml и словари api/index.ts; новые не выдумывать.",
        "Переиспользовать PendingCard и ConfirmCheck (экспортировать со страниц), существующие shadcn-компоненты и токены темы; дизайн-язык сохранить (ахроматический oklch, Geist, radius 0.625rem, русский UI).",
        "Не копировать баги макета B: min-width:900px + overflow:hidden, мёртвые кнопки, глобальные списки на все проекты без фильтра проекта.",
    ],
    "acceptance_criteria": [
        "Страница агрегирует по всем проектам: ожидающие одобрения/эскалации с кнопками Одобрить/Отклонить и пояснением; зависимые проверки с кнопкой подтверждения; сессии suspended/blocked с кнопками Возобновить/Остановить и ссылкой на сессию.",
        "Карточка показывает проект, задачу/агента и что именно система хочет (action/risk/reason/статус).",
        "Действия идут существующим API; списки обновляются по SSE без перезагрузки; отказ сервера — его текстом в карточке.",
        "Пустое состояние «система ничего не ждёт»; счётчик ожидающего в навигации и в колонке проектов.",
        "В новом рабочем пространстве страница интегрирована по макетам эпика (зона действий оператора/чат), отдельный маршрут сохранён и не ломает существующие.",
        "npm run build и make web-lint web-test web-api-check зелёные; новая логика в lib/*.ts покрыта *.test.ts; сценарии прокликаны в браузере.",
    ],
    "verification_command": "make web-build web-lint web-test web-api-check",
    "priority": 90,
}
new = call("POST", f"/stories/{STORY_CHAT}/tasks", body)
print("page task:", new["id"], new["status"])
call("PATCH", f"/tasks/{new['id']}/status", {"status": "ready"})
for dep in (CHAT, approvals_chat):
    call("POST", f"/tasks/{new['id']}/dependencies", {"depends_on_task_id": dep})
print("deps:", CHAT[:8], approvals_chat[:8])

# 3. Эпик — в ready и сессия тимлида на него: дизайн продолжается без оператора.
call("PATCH", f"/tasks/{EPIC}/status", {"status": "ready"})
s = call("POST", f"/agents/{TEAMLEAD}/sessions", {"task_id": EPIC})
print("teamlead session:", s["id"][:8], s["status"])

# DeepForge

**DeepSeek-native, cost-aware coding harness** — самостоятельный CLI coding agent.

DeepForge owns the agent loop, tools, session lifecycle, permission model,
usage/cost accounting, and task verification. One process = one session.

## Status

`0.2.0-stage2` — Stage 2 (process-per-session) complete. 67 automated tests
pass. See `docs/IMPLEMENTATION_PLAN.md` (single source of truth) and
`docs/IMPLEMENTATION_STATUS.md`.

## Requirements

- Node.js 20+ (developed on Node 26, Windows 11)
- npm 10+
- DeepSeek API key (`deepseek-flash` verified)
- Git recommended

## Quick start

```bash
npm install
npm run build
node dist/cli.js init        # creates .env from .env.example
# edit .env: DEEPSEEK_API_KEY=..., DEEPSEEK_MODEL=deepseek-flash
node dist/cli.js doctor      # checks env, git, API reachability
```

## Usage

One-shot task (process-per-session):

```bash
node dist/cli.js run "Inspect this repository and explain its architecture"
node dist/cli.js run "Fix the failing test" --yes          # auto-approve tools
node dist/cli.js run "continue work" --session <id>        # explicit session
node dist/cli.js resume <session-id> [task...]
```

Interactive REPL with slash commands:

```bash
node dist/cli.js            # or: node dist/cli.js chat
# deepforge> /help  /model  /permissions  /budget  /cost  /resume  /new  /yes  /exit
# anything else = task for the agent
```

Sessions & cost:

```bash
node dist/cli.js sessions
node dist/cli.js session show <id>
node dist/cli.js session export <id>
node dist/cli.js usage [session-id]
node dist/cli.js cost [--session <id>] [--today]
```

## Tools

`list_files` · `read_file` (line ranges) · `search_text` (regex, context) ·
`git_status` · `git_diff` · `write_file` (preview + backup) ·
`apply_patch` · `run_command` (risk-classified)

## Safety model

- Central permission gate: categories `read / write / execute / destructive /
  network`, policies `deny / ask / allow / session` per category and per tool.
- Approval prompt offers allow-once / allow-for-session / deny.
- Workspace boundary enforced with realpath — `../`, absolute paths and
  symlink escapes are rejected; sensitive files (`.env`, keys, credentials)
  are never read into model context.
- Commands classified heuristically; destructive/network ops get stricter policy.
- Session lock prevents two processes owning one session; state survives
  Ctrl+C and crashes; corrupt runtime state fails safe instead of resetting
  budget accounting.
- Loop detection stops repeated identical calls (persisted per session).

## Configuration

Precedence: env vars > `.deepforge/config.json` > defaults.
Secrets only in `.env` (gitignored). Key settings:

```
DEEPSEEK_API_KEY, DEEPSEEK_BASE_URL, DEEPSEEK_MODEL
DEEPFORGE_WORKSPACE, DEEPFORGE_MAX_TURNS
DEEPFORGE_PERMISSION_{READ,WRITE,EXECUTE,DESTRUCTIVE,NETWORK}
DEEPFORGE_BUDGET_USD, DEEPFORGE_BUDGET_TOKENS, DEEPFORGE_BUDGET_REQUESTS
DEEPFORGE_REQUIRE_PRICE_FOR_USD  # default true: doctor fails USD budget without price
DEEPFORGE_PRICE_SCHEDULE   # JSON file with per-model USD prices
```

## Development

```bash
npm run dev        # tsx, no build needed
npm run typecheck  # src + tests
npm test           # 67 tests, no API key required
```

See `docs/SPECIFICATION.md`, `docs/IMPLEMENTATION_PLAN.md`,
`docs/ROADMAP.md`, `docs/DECISIONS.md`, `docs/IMPLEMENTATION_STATUS.md`,
`docs/ACCEPTANCE.md`.

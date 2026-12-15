# DeepForge

**DeepSeek-native, cost-aware coding harness** — самостоятельный CLI coding agent.

DeepForge is designed around a small, auditable agent loop, explicit tool permissions,
stable prompt prefixes, provider-aware usage accounting, and verifiable task completion.

## Status

`0.1.0-dev` — initial engineering scaffold. The architecture and interfaces are established;
the MVP implementation is intentionally conservative and does not yet claim production readiness.

## Requirements

- Node.js 20+
- npm 10+
- DeepSeek API key (or another OpenAI-compatible endpoint)
- Git recommended

## Quick start

```bash
npm install
cp .env.example .env
# Put your API key in .env
npm run build
node dist/cli.js --help
```

On PowerShell:

```powershell
Copy-Item .env.example .env
```

## Initial commands

```bash
deepforge init
deepforge doctor
deepforge run "Inspect this repository and explain its architecture"
deepforge run "Fix the failing test" --approve-tools
deepforge cost
deepforge sessions
```

The initial scaffold implements the CLI entry point, configuration, OpenAI-compatible
provider adapter, session persistence, usage/cost accounting, and a constrained tool
registry. The next development increments add robust streaming, patch-based editing,
project indexing, test verification, and multi-agent orchestration.

## Safety model

- Read-only tools are available by default.
- Shell commands and file writes require explicit approval.
- The process does not automatically commit, push, delete, or overwrite user work.
- Tool execution is bounded by timeout and workspace root.
- Never put API keys into source control.

## Design principles

1. Quality before token savings.
2. Measure actual usage; never estimate cache savings as fact.
3. Preserve stable prompt prefixes.
4. Keep tool schemas small and load capabilities only when needed.
5. One writer per workspace in the MVP.
6. Verify changes with tests and diffs before declaring success.
7. Make every autonomous action observable and recoverable.

See `docs/SPECIFICATION.md` for the full technical specification and `docs/ROADMAP.md`
for implementation milestones.

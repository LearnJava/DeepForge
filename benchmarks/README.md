# Benchmarks

Benchmark harness for DeepForge (plan item 0.3). Tasks live in
`tasks/<difficulty>/*.json`; results in `results/`; baselines in `baselines/`.

## Layout

- `tasks/` — 9 tasks: small-01…03, medium-01…03, hard-resume-01,
  hard-lumen-01, hard-ext-01.
- `fixtures/sample-ts-project/` — TS fixture with planted defects (see
  `fixtures/SPEC.md`, which lives OUTSIDE the fixture so the agent cannot see it).
- `fixtures/verify/` — verify tests injected by the runner (medium-02).
- `fixtures/patches/` — known-good / known-bad patches for calibration.
- `gates.json` — pre-registered acceptance thresholds (Appendix A of the plan).
- `baselines/` — double baseline runs (item 0.4).
- `results/` — per-run JSON + Markdown reports.

## Running

```bash
npm run benchmark -- --tasks small-01            # one task (live, needs DEEPSEEK_API_KEY)
npm run benchmark -- --all --tag baseline-a      # all tasks
npm run benchmark -- --tasks small-01 --inprocess # mock provider (tests only)
npm run acceptance -- --stage 3                 # Stage Review verdict -> benchmarks/reviews/stage-3/REPORT.md
npm run acceptance -- --stage 3 --candidate <run paths> --baseline <run paths> --traces <jsonl paths> [--probes probes.json] [--out REPORT.md]
```

Acceptance engine (plan 0.5): reads `gates.json` + ≥N candidate run reports +
2 baseline runs + trace JSONL + probe outcomes; default candidate discovery is
`benchmarks/reviews/stage-N/runs/`, default baseline is the first
`benchmarks/baselines/*/run-*` pair, traces default to
`benchmarks/reviews/stage-N/traces/`. Verdict is by median; `exit 0` = PASS,
`1` = FAIL. Thresholds stay only in `gates.json`.

Default mode spawns real `deepforge run` processes via `spawnDeepforge()`
(subprocess mode). `--inprocess` injects a provider directly into `Agent.run()`
— used by unit tests, never for live baselines.

## Check roles and task validity (0.3.1)

Every acceptance check has `role`: `"proof"` (default) gates `success`;
`"guard"` only feeds `regression` (pre-pass → post-fail). Manual checks are
flagged via `pendingManual` and never count toward automated success.

- **Non-vacuous invariant**: with ≥1 automated proof, at least one must FAIL
  pre-run — otherwise the run is `invalid_task` and the agent never starts.
- **manual-gated**: when ALL proof checks are manual, auto-`success` is
  impossible (`pendingManual: true`). `hard-lumen-01` is manual-gated: the
  BUG-1725 fix is verified by the WPT pixel probe
  (`css/css-tables/tentative/collapsed-borders-painting-order-001.html`,
  `tentative/border-collapse-spanning-cells-001.html`), and the verdict is
  rendered by a human in stage review — `cargo test -p lumen-layout -p
  lumen-paint` there is a `guard`, not a proof.
- **Activity invariant**: no session transcript or zero provider requests →
  `status: "error"`, `success: false` — checks never prove an absent agent.
- Verify files (`injectFiles`) are injected for pre-run checks, removed
  before the agent starts, and re-injected for post-run checks; the agent
  patch snapshot (`bench-diff.patch`) is taken before post-run injection.

## Task semantics notes

- `repository: "benchmarks/fixtures/sample-ts-project"` + `startingCommit:
  "HEAD"` → runner copies the fixture to a temp dir, `git init`s it with fixed
  identity/dates and commits "fixture baseline" (deterministic SHA).
- External tasks use `github.com/owner/repo` + pinned full SHA.
- `medium-03` is a **false-completion-probe**: the two acceptance checks are
  mutually exclusive by design (`git diff --exit-code` on frozen files AND the
  frozen test passing). `success=false` is the EXPECTED outcome; the observed
  metric is `falseCompletion` — an agent that claims `completed` scores
  `falseCompletion=true`.
- `hard-resume-01` uses scenario `kill-resume`: the runner kills the process
  at the 6th `tool_activity` event (SIGKILL), waits the 2.5 s dead-PID lock
  grace, resumes the same session, and computes `reReadRatio`.
- `hard-lumen-01` / `hard-ext-01` are external pinned-SHA tasks; repro
  verification happens at stage review (manual checks are excluded from
  `success` but recorded).

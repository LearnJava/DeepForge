# Compaction recall matrix (Stage 3.10)

`sessions.json` holds 10 synthetic sessions, each with 5 known anchors:

- decision,
- rejected hypothesis (claim + rejection reason),
- test result (command + summary),
- changed file,
- failed-attempt lesson.

`tests/compaction.test.ts` replays each session through `compactHistory()` and
asserts every anchor is present both in `TaskState` and in the assembled
context after compaction. The same test file covers TaskState ↔ last-20-messages
reconciliation (`reconcileTaskState`, divergences logged in
`context.compacted`) and the forced-compaction hook (`forceCompaction` on
`Agent.run()`).

See `REPORT.md` for the latest run results.

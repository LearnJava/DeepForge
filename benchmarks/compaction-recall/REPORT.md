# Compaction recall — Stage 3.10 report

Date: 2026-12-16. Layer: L2 (synthetic sessions, deterministic, no API key).

## Matrix

10 synthetic sessions from `sessions.json` (filler pairs 0…18; sessions with
more than 10 filler pairs have anchors older than the 20-message reconciliation
window).

Per session checked (blocking on any failure):

| Anchor | In TaskState | In assembled context |
|---|---|---|
| decision | ✅ | ✅ |
| rejected hypothesis + reason | ✅ | ✅ |
| test result (command + summary) | ✅ | ✅ |
| changed file | ✅ | ✅ |
| failed-attempt lesson | ✅ | ✅ |

Result: **10/10 sessions pass** (50/50 anchor kinds in TaskState and in
context; 70/70 context value checks). All 10 `context.compacted` events were
emitted with `applied: true` and a `divergences[]` array.

## Reconciliation and forced hook

- `reconciliation logs divergence`: `reconcileTaskState()` reports both
  `state_only` (TaskState item absent from the last 20 messages) and
  `message_only` (recent tool call absent from TaskState) divergences, and
  `compactHistory()` logs them in the `context.compacted` trace payload.
- `forced compaction hook works`: `AgentOptions.forceCompaction` triggers a
  manual compaction below the token threshold, emits `context.compacted`
  (`reason: "manual"`, `applied: true`) and replaces the next request history
  with the compacted context pack.

## Commands

```
npx tsx --test tests/compaction.test.ts   # 17/17 pass
npm test                                  # full gate
npm run typecheck
npm run build
```

## Limitations

- Synthetic sessions, not a live model benchmark; L5 summary remains the
  deterministic TaskState digest.
- Anchor validation is fail-closed for the five anchor kinds above; an oversized
  anchor set under a tiny token budget will reject compaction instead of
  silently dropping an anchor.

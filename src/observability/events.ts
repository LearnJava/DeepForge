/** Trace event types (Appendix C of docs/IMPLEMENTATION_PLAN.md). */
export type TraceEventType =
  | "context.built"
  | "context.compacted"
  | "taskstate.updated"
  | "plan.updated"
  | "evidence.added"
  | "tool.called"
  | "tool.intent"
  | "file.cache_hit"
  | "loop.detected"
  | "progress.stalled"
  | "progress.updated"
  | "completion.checked"
  | "test.run"
  | "policy.violation"
  | "budget.cost_unknown"
  | "budget.exceeded"
  | "resume.mismatch"
  | "cache.hit"
  | "cache.analytics"
  | "prefix.built"
  | "memory.retrieval"
  | "symbolQuery";

export interface TraceEvent {
  ts: number;
  sessionId: string;
  type: TraceEventType;
  payload: Record<string, unknown>;
}

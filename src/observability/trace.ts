import fs from "node:fs/promises";
import path from "node:path";
import type { TraceEvent, TraceEventType } from "./events.js";

/**
 * Append-only JSONL trace for one session (`<id>.trace.jsonl`).
 * Separate from the transcript: tools and trace-view never mix them.
 * Observability must never break the agent run, so write errors are swallowed.
 */
export class TraceWriter {
  private queue: Promise<void> = Promise.resolve();

  constructor(private readonly file: string, private readonly sessionId: string) {}

  append(type: TraceEventType, payload: Record<string, unknown> = {}): Promise<void> {
    return this.appendEvent({ ts: Date.now(), sessionId: this.sessionId, type, payload });
  }

  appendEvent(event: TraceEvent): Promise<void> {
    const line = `${JSON.stringify(event)}\n`;
    this.queue = this.queue
      .then(async () => {
        await fs.mkdir(path.dirname(this.file), { recursive: true });
        await fs.appendFile(this.file, line, "utf8");
      })
      .catch(() => { /* trace failure must not break the run */ });
    return this.queue;
  }
}

/** Reads a trace file; corrupt lines are counted and skipped. Missing file = empty trace. */
export async function readTrace(file: string): Promise<{ events: TraceEvent[]; corruptLines: number }> {
  let raw: string;
  try {
    raw = await fs.readFile(file, "utf8");
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === "ENOENT") return { events: [], corruptLines: 0 };
    throw error;
  }
  const events: TraceEvent[] = [];
  let corruptLines = 0;
  for (const line of raw.split(/\r?\n/)) {
    if (!line.trim()) continue;
    try {
      events.push(JSON.parse(line) as TraceEvent);
    } catch {
      corruptLines++;
    }
  }
  return { events, corruptLines };
}

export interface ContextDecision {
  ts: number;
  type: "context.built" | "context.compacted";
  /** Layer sizes or kept-message info recorded by the event, if any. */
  layers: Record<string, unknown>;
  /** What was dropped or truncated when this decision was made. */
  dropped: unknown[];
  payload: Record<string, unknown>;
}

/** Reconstructs context decisions (what entered context, what was dropped) from trace events. */
export function reconstructContextDecisions(events: TraceEvent[]): ContextDecision[] {
  const out: ContextDecision[] = [];
  for (const e of events) {
    if (e.type !== "context.built" && e.type !== "context.compacted") continue;
    const layers = e.payload.layers ?? e.payload.sizes ?? e.payload.kept;
    out.push({
      ts: e.ts,
      type: e.type,
      layers: layers && typeof layers === "object" ? layers as Record<string, unknown> : {},
      dropped: Array.isArray(e.payload.dropped) ? e.payload.dropped : [],
      payload: e.payload
    });
  }
  return out;
}

/** Human-readable trace-view report used by scripts/trace-view.ts. */
export function formatTraceView(events: TraceEvent[]): string {
  const lines: string[] = [];
  const toolCalls = events.filter(e => e.type === "tool.called").length;
  lines.push(`events=${events.length} tool.called=${toolCalls}`);
  const decisions = reconstructContextDecisions(events);
  lines.push(`context decisions=${decisions.length}`);
  for (const d of decisions) {
    lines.push(`[${new Date(d.ts).toISOString()}] ${d.type}`);
    if (Object.keys(d.layers).length) lines.push(`  kept: ${JSON.stringify(d.layers)}`);
    if (d.dropped.length) {
      lines.push("  dropped:");
      for (const item of d.dropped) lines.push(`    - ${typeof item === "string" ? item : JSON.stringify(item)}`);
    }
    const summary = ["reason", "messagesBefore", "messagesAfter"]
      .filter(k => d.payload[k] !== undefined)
      .map(k => `${k}=${String(d.payload[k])}`)
      .join(" ");
    if (summary) lines.push(`  ${summary}`);
  }
  return lines.join("\n");
}

import fs from "node:fs/promises";
import path from "node:path";
import type { AgentStatus, ChatMessage, Usage } from "../types.js";

export const SESSION_FORMAT_VERSION = 1;

export interface SessionEvent {
  v?: number;
  type: "session" | "message" | "usage" | "tool" | "state";
  at: string;
  data: unknown;
}

export interface SessionMeta {
  id: string;
  task?: string;
  model?: string;
  workspace?: string;
  createdAt?: string;
  updatedAt?: string;
  status?: AgentStatus;
  messageCount: number;
  usageCount: number;
}

export interface PendingIntent {
  callId: string;
  toolName: string;
  argsHash: string;
  startedAt: number;
  status: "started" | "finished";
  /** Set on resume for started-but-unfinished intents (unconfirmed side effect). */
  unconfirmed?: boolean;
}

/** Mutable per-session runtime state persisted between process runs. */
export interface RuntimeState {
  version: 1;
  /** key = toolName + normalized args; value tracks consecutive identical results. */
  repeatCalls: Record<string, { count: number; resultHash: string }>;
  /** Persisted across resume so completion verification is not skipped. */
  mutatingToolUsed: boolean;
  /** Write-ahead intent log for non-read tool calls. */
  pendingIntents: PendingIntent[];
  totals: {
    requests: number; promptTokens: number; completionTokens: number; cachedTokens: number; toolCalls: number;
    /** null = unknown, never 0 (ADR-008). */
    costUsd: number | null;
    costUnknown?: boolean;
    requestsWithoutCostEstimate?: number;
    requestsWithoutUsage?: number;
  };
  updatedAt: string;
}

export function emptyRuntimeState(): RuntimeState {
  return {
    version: 1,
    repeatCalls: {},
    mutatingToolUsed: false,
    pendingIntents: [],
    totals: {
      requests: 0, promptTokens: 0, completionTokens: 0, cachedTokens: 0, toolCalls: 0,
      costUsd: 0, costUnknown: false, requestsWithoutCostEstimate: 0, requestsWithoutUsage: 0
    },
    updatedAt: new Date().toISOString()
  };
}

export class SessionStore {
  private readonly dir: string;

  constructor(workspace: string) {
    this.dir = path.join(workspace, ".deepforge", "sessions");
  }

  /** Flat per-session file path, e.g. sessionPath(id, "trace.jsonl"). */
  sessionPath(sessionId: string, extension: string): string {
    // Prevent path traversal via crafted session ids.
    if (!/^[\w.-]+$/.test(sessionId)) throw new Error(`Invalid session id: ${sessionId}`);
    return path.join(this.dir, `${sessionId}.${extension.replace(/^\./, "")}`);
  }

  private file(sessionId: string): string {
    return this.sessionPath(sessionId, "jsonl");
  }

  async append(sessionId: string, event: SessionEvent): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const stamped: SessionEvent = { v: SESSION_FORMAT_VERSION, ...event };
    await fs.appendFile(this.file(sessionId), `${JSON.stringify(stamped)}\n`, "utf8");
  }

  /** Reads events; corrupt lines are skipped and reported, never fatal. */
  async read(sessionId: string): Promise<{ events: SessionEvent[]; corruptLines: number }> {
    try {
      const raw = await fs.readFile(this.file(sessionId), "utf8");
      const events: SessionEvent[] = [];
      let corruptLines = 0;
      for (const line of raw.split(/\r?\n/)) {
        if (!line.trim()) continue;
        try {
          events.push(JSON.parse(line) as SessionEvent);
        } catch {
          corruptLines++;
        }
      }
      return { events, corruptLines };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return { events: [], corruptLines: 0 };
      throw error;
    }
  }

  async saveMessage(sessionId: string, message: ChatMessage): Promise<void> {
    await this.append(sessionId, { type: "message", at: new Date().toISOString(), data: message });
  }

  async saveUsage(sessionId: string, usage: Usage, model: string, latencyMs: number): Promise<void> {
    await this.append(sessionId, {
      type: "usage", at: new Date().toISOString(), data: { usage, model, latencyMs }
    });
  }

  async saveState(sessionId: string, status: AgentStatus, detail?: string): Promise<void> {
    await this.append(sessionId, {
      type: "state", at: new Date().toISOString(), data: { status, ...(detail ? { detail } : {}) }
    });
  }

  async saveSessionMeta(sessionId: string, meta: { task: string; model: string; workspace: string }): Promise<void> {
    await this.append(sessionId, {
      type: "session", at: new Date().toISOString(), data: meta
    });
  }

  /** Conversation history reconstructed from message events. */
  async getMessages(sessionId: string): Promise<ChatMessage[]> {
    const { events } = await this.read(sessionId);
    return events
      .filter(e => e.type === "message")
      .map(e => e.data as ChatMessage);
  }

  async getUsage(sessionId: string): Promise<Array<{ usage: Usage; model: string; latencyMs: number; at: string }>> {
    const { events } = await this.read(sessionId);
    return events
      .filter(e => e.type === "usage")
      .map(e => ({ ...(e.data as { usage: Usage; model: string; latencyMs: number }), at: e.at }));
  }

  async getStatus(sessionId: string): Promise<AgentStatus | undefined> {
    const { events } = await this.read(sessionId);
    const states = events.filter(e => e.type === "state");
    const last = states[states.length - 1];
    return last ? (last.data as { status: AgentStatus }).status : undefined;
  }

  async list(): Promise<string[]> {
    try {
      const names = await fs.readdir(this.dir);
      return names.filter(name => name.endsWith(".jsonl")).map(name => name.slice(0, -6)).sort().reverse();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }

  async summarize(sessionId: string): Promise<SessionMeta> {
    const { events } = await this.read(sessionId);
    const meta: SessionMeta = {
      id: sessionId,
      messageCount: 0,
      usageCount: 0
    };
    for (const e of events) {
      meta.updatedAt = e.at;
      if (e.type === "session") {
        const d = e.data as { task?: string; model?: string; workspace?: string };
        if (d.task !== undefined) meta.task = d.task;
        if (d.model !== undefined) meta.model = d.model;
        if (d.workspace !== undefined) meta.workspace = d.workspace;
        meta.createdAt ??= e.at;
      }
      if (e.type === "message") meta.messageCount++;
      if (e.type === "usage") meta.usageCount++;
      if (e.type === "state") meta.status = (e.data as { status: AgentStatus }).status;
    }
    return meta;
  }

  /** Atomic JSON snapshot (tmp + rename) for recovery/debugging. */
  async writeSnapshot(sessionId: string, name: string, data: unknown): Promise<string> {
    await fs.mkdir(path.join(this.dir, "..", "snapshots"), { recursive: true });
    const file = path.join(this.dir, "..", "snapshots", `${sessionId}-${name}.json`);
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(data, null, 2), "utf8");
    await fs.rename(tmp, file);
    return file;
  }

  private stateFile(sessionId: string): string {
    return path.join(this.dir, `${sessionId}.state.json`);
  }

  async saveRuntimeState(sessionId: string, state: RuntimeState): Promise<void> {
    state.updatedAt = new Date().toISOString();
    const file = this.stateFile(sessionId);
    await fs.mkdir(this.dir, { recursive: true });
    const tmp = `${file}.tmp`;
    await fs.writeFile(tmp, JSON.stringify(state), "utf8");
    await fs.rename(tmp, file);
  }

  /**
   * Loads runtime state. Distinguishes:
   * - "ok": valid state loaded
   * - "missing": no state file yet (fresh session) — safe to start empty
   * - "corrupt": file exists but cannot be parsed — caller MUST NOT continue
   *   with reset totals (budget/repeat state would be silently lost)
   */
  async loadRuntimeState(sessionId: string): Promise<{ state: RuntimeState; status: "ok" | "missing" | "corrupt" }> {
    let raw: string;
    try {
      raw = await fs.readFile(this.stateFile(sessionId), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { state: emptyRuntimeState(), status: "missing" };
      }
      return { state: emptyRuntimeState(), status: "corrupt" };
    }
    try {
      const parsed = JSON.parse(raw) as RuntimeState;
      if (parsed.version !== 1 || typeof parsed.repeatCalls !== "object" || !parsed.totals) {
        return { state: emptyRuntimeState(), status: "corrupt" };
      }
      // Backward compatibility: older state files lack these fields.
      if (typeof parsed.mutatingToolUsed !== "boolean") parsed.mutatingToolUsed = false;
      if (!Array.isArray(parsed.pendingIntents)) parsed.pendingIntents = [];
      return { state: parsed, status: "ok" };
    } catch {
      return { state: emptyRuntimeState(), status: "corrupt" };
    }
  }

  async exportSession(sessionId: string): Promise<string> {
    const { events, corruptLines } = await this.read(sessionId);
    return JSON.stringify({ sessionId, formatVersion: SESSION_FORMAT_VERSION, corruptLines, events }, null, 2);
  }
}

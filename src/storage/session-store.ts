import fs from "node:fs/promises";
import path from "node:path";
import type { ChatMessage, Usage } from "../types.js";

export interface SessionEvent {
  type: "message" | "usage" | "tool" | "state";
  at: string;
  data: unknown;
}

export class SessionStore {
  private readonly dir: string;

  constructor(workspace: string) {
    this.dir = path.join(workspace, ".deepforge", "sessions");
  }

  async append(sessionId: string, event: SessionEvent): Promise<void> {
    await fs.mkdir(this.dir, { recursive: true });
    const file = path.join(this.dir, `${sessionId}.jsonl`);
    await fs.appendFile(file, `${JSON.stringify(event)}\n`, "utf8");
  }

  async read(sessionId: string): Promise<SessionEvent[]> {
    const file = path.join(this.dir, `${sessionId}.jsonl`);
    try {
      const raw = await fs.readFile(file, "utf8");
      return raw.split(/\r?\n/).filter(Boolean).map(line => JSON.parse(line) as SessionEvent);
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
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

  async list(): Promise<string[]> {
    try {
      const names = await fs.readdir(this.dir);
      return names.filter(name => name.endsWith(".jsonl")).map(name => name.slice(0, -6));
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") return [];
      throw error;
    }
  }
}

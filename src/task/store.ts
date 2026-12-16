import { createHash } from "node:crypto";
import fs from "node:fs/promises";
import path from "node:path";
import { SessionStore } from "../storage/session-store.js";
import { emptyTaskState, type Evidence, type TaskState } from "./types.js";

export type LoadStatus = "ok" | "missing" | "corrupt";

/** Deterministic evidence id: ev_ + sha1(`${type}:${ref}:${summary}:${at}`).slice(0,16). */
export function makeEvidenceId(type: Evidence["type"], ref: string, summary: string, at: number): string {
  return "ev_" + createHash("sha1").update(`${type}:${ref}:${summary}:${at}`).digest("hex").slice(0, 16);
}

export function createEvidence(input: Omit<Evidence, "id">): Evidence {
  return { id: makeEvidenceId(input.type, input.ref, input.summary, input.at), ...input };
}

async function writeJsonAtomic(file: string, data: unknown): Promise<void> {
  await fs.mkdir(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data), "utf8");
  await fs.rename(tmp, file);
}

function isTaskState(value: unknown): value is TaskState {
  if (!value || typeof value !== "object") return false;
  const s = value as Partial<TaskState>;
  return s.schemaVersion === 1 &&
    typeof s.goal === "string" &&
    Array.isArray(s.acceptanceCriteria) &&
    Array.isArray(s.constraints) &&
    Array.isArray(s.plan) &&
    Array.isArray(s.decisions) &&
    Array.isArray(s.verifiedFacts) &&
    Array.isArray(s.openHypotheses) &&
    Array.isArray(s.inspectedFiles) &&
    Array.isArray(s.changedFiles) &&
    Array.isArray(s.testResults) &&
    Array.isArray(s.failedAttempts) &&
    Array.isArray(s.openQuestions) &&
    typeof s.nextAction === "string" &&
    typeof s.updatedAt === "number";
}

function isEvidenceList(value: unknown): value is Evidence[] {
  if (!Array.isArray(value)) return false;
  return value.every(item => {
    if (!item || typeof item !== "object") return false;
    const e = item as Partial<Evidence>;
    return typeof e.id === "string" && typeof e.type === "string" &&
      typeof e.ref === "string" && typeof e.summary === "string" && typeof e.at === "number";
  });
}

/** Persists TaskState and Evidence under the flat session layout (atomic tmp+rename). */
export class TaskStore {
  private readonly sessions: SessionStore;

  constructor(workspace: string) {
    this.sessions = new SessionStore(workspace);
  }

  taskStatePath(sessionId: string): string {
    return this.sessions.sessionPath(sessionId, "task-state.json");
  }

  evidencePath(sessionId: string): string {
    return this.sessions.sessionPath(sessionId, "evidence.json");
  }

  async saveTaskState(sessionId: string, state: TaskState): Promise<void> {
    await writeJsonAtomic(this.taskStatePath(sessionId), state);
  }

  async saveEvidence(sessionId: string, evidence: Evidence[]): Promise<void> {
    await writeJsonAtomic(this.evidencePath(sessionId), evidence);
  }

  async loadTaskState(sessionId: string): Promise<{ state: TaskState; status: LoadStatus }> {
    let raw: string;
    try {
      raw = await fs.readFile(this.taskStatePath(sessionId), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { state: emptyTaskState(), status: "missing" };
      }
      return { state: emptyTaskState(), status: "corrupt" };
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!isTaskState(parsed)) return { state: emptyTaskState(), status: "corrupt" };
      return { state: parsed, status: "ok" };
    } catch {
      return { state: emptyTaskState(), status: "corrupt" };
    }
  }

  async loadEvidence(sessionId: string): Promise<{ evidence: Evidence[]; status: LoadStatus }> {
    let raw: string;
    try {
      raw = await fs.readFile(this.evidencePath(sessionId), "utf8");
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code === "ENOENT") {
        return { evidence: [], status: "missing" };
      }
      return { evidence: [], status: "corrupt" };
    }
    try {
      const parsed = JSON.parse(raw) as unknown;
      if (!isEvidenceList(parsed)) return { evidence: [], status: "corrupt" };
      return { evidence: parsed, status: "ok" };
    } catch {
      return { evidence: [], status: "corrupt" };
    }
  }
}

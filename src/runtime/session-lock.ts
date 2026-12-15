import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

/**
 * Process-level session lock. One DeepForge process may own a session at a
 * time. The lock is a small JSON file created with O_EXCL containing a unique
 * ownership token; release only deletes the file if the token still matches,
 * so a stale owner can never remove a newer owner's lock.
 *
 * Stale policy (priority: never allow double ownership):
 * - parseable lock, PID alive            -> held, regardless of file age
 * - parseable lock, PID dead             -> stale after GRACE_MS (write-race guard;
 *                                          a dead PID cannot resume the session,
 *                                          so crash -> resume works promptly)
 * - corrupt/mid-write lock               -> stale only after STALE_MS
 * - fresh but unverifiable lock          -> error, never auto-deleted
 *
 * Stale recovery renames the lock to a unique trash path first; if the
 * renamed content turns out to be a live lock (lost race), it is restored.
 */

const STALE_MS = 10 * 60 * 1000; // 10min for corrupt/unparseable locks
const GRACE_MS = 2_000;          // 2s for dead-PID locks (crash-resume friendly)

export interface SessionLock {
  release(): void;
}

export class SessionLockError extends Error {}

interface LockInfo {
  pid: number;
  sessionId?: string;
  /** Ownership token (absent in pre-Stage-2 lock files). */
  token?: string;
  at?: string;
}

function lockPath(sessionsDir: string, sessionId: string): string {
  return path.join(sessionsDir, `${sessionId}.lock`);
}

/**
 * process.kill(pid, 0) semantics:
 * - success        -> process exists
 * - ESRCH          -> no such process
 * - EPERM          -> process EXISTS but we may not signal it -> treat as alive
 * - anything else  -> unknown; treat as alive (safe side)
 */
export function pidAlive(pid: number): boolean {
  if (!Number.isInteger(pid) || pid <= 0) return false;
  try {
    process.kill(pid, 0);
    return true;
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code;
    if (code === "ESRCH") return false;
    return true; // EPERM and unknown errors: assume alive
  }
}

function parseLock(file: string): LockInfo | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<LockInfo>;
    if (typeof parsed.pid === "number") {
      return parsed as LockInfo;
    }
  } catch { /* corrupt or mid-write */ }
  return null;
}

function fileAgeMs(file: string): number {
  try {
    return Date.now() - fs.statSync(file).mtimeMs;
  } catch {
    return 0;
  }
}

type LockVerdict = "free" | "held" | "stale" | "recent-unknown";

function inspectLock(file: string): LockVerdict {
  if (!fs.existsSync(file)) return "free";
  const info = parseLock(file);
  const age = fileAgeMs(file);
  if (info) {
    if (pidAlive(info.pid)) return "held";
    return age > GRACE_MS ? "stale" : "recent-unknown";
  }
  return age > STALE_MS ? "stale" : "recent-unknown";
}

/**
 * Atomically moves a stale lock aside. Returns true if WE removed it.
 * If the file turned out to contain a live lock (recovery race), it is
 * restored and false is returned.
 */
function reclaimStale(file: string): boolean {
  const trash = `${file}.reclaim-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  try {
    fs.renameSync(file, trash);
  } catch {
    return false; // already gone or raced — re-inspect will tell
  }
  // Verify what we actually moved: a fresh lock may have been created between
  // our inspect and the rename.
  const moved = parseLock(trash);
  if (moved && pidAlive(moved.pid)) {
    try { fs.renameSync(trash, file); } catch { /* best effort restore */ }
    return false;
  }
  try { fs.unlinkSync(trash); } catch { /* fine */ }
  return true;
}

export function acquireSessionLock(workspace: string, sessionId: string): SessionLock {
  const sessionsDir = path.join(workspace, ".deepforge", "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const file = lockPath(sessionsDir, sessionId);

  for (let attempt = 0; attempt < 4; attempt++) {
    const verdict = inspectLock(file);
    if (verdict === "held") {
      const info = parseLock(file);
      throw new SessionLockError(
        `Session ${sessionId} is already running in another process (pid ${info?.pid ?? "?"}).`
      );
    }
    if (verdict === "recent-unknown") {
      // Fresh but unverifiable (mid-write or just-died owner). Never delete.
      throw new SessionLockError(
        `Session ${sessionId} has a recent unverifiable lock. Retry shortly or inspect .deepforge/sessions/.`
      );
    }
    if (verdict === "stale") {
      reclaimStale(file);
      continue; // re-inspect: another process may have recovered first
    }

    // verdict === "free": atomic create.
    const token = crypto.randomBytes(8).toString("hex");
    const info: LockInfo = {
      pid: process.pid,
      sessionId,
      token,
      at: new Date().toISOString()
    };
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, JSON.stringify(info));
      fs.closeSync(fd);
      let released = false;
      return {
        release() {
          if (released) return;
          released = true;
          releaseLock(file, token);
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      // Someone else created it between inspect and create — loop re-inspects.
    }
  }
  throw new SessionLockError(`Could not acquire lock for session ${sessionId} after retries.`);
}

/** Deletes the lock only if it still belongs to us (token match). */
function releaseLock(file: string, token: string): void {
  try {
    const info = parseLock(file);
    if (info && info.token === token && typeof info.pid === "number") {
      fs.unlinkSync(file);
    }
    // If the lock is gone or owned by someone else — do nothing.
  } catch {
    // Lock already gone or unreadable — nothing safe to delete.
  }
}

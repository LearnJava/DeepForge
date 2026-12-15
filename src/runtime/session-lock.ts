import fs from "node:fs";
import path from "node:path";

/**
 * Process-level session lock. One DeepForge process may own a session at a
 * time. The lock is a small JSON file created with O_EXCL; stale locks
 * (dead PID or older than STALE_MS) are broken automatically.
 */

const STALE_MS = 24 * 60 * 60 * 1000; // 24h

export interface SessionLock {
  release(): void;
}

export class SessionLockError extends Error {}

function lockPath(sessionsDir: string, sessionId: string): string {
  return path.join(sessionsDir, `${sessionId}.lock`);
}

function pidAlive(pid: number): boolean {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
}

export function acquireSessionLock(workspace: string, sessionId: string): SessionLock {
  const sessionsDir = path.join(workspace, ".deepforge", "sessions");
  fs.mkdirSync(sessionsDir, { recursive: true });
  const file = lockPath(sessionsDir, sessionId);

  for (let attempt = 0; attempt < 2; attempt++) {
    try {
      const fd = fs.openSync(file, "wx");
      fs.writeSync(fd, JSON.stringify({ pid: process.pid, sessionId, at: new Date().toISOString() }));
      fs.closeSync(fd);
      return {
        release() {
          try { fs.unlinkSync(file); } catch { /* already gone */ }
        }
      };
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "EEXIST") throw error;
      // Lock exists — check staleness.
      let stale = false;
      try {
        const stat = fs.statSync(file);
        if (Date.now() - stat.mtimeMs > STALE_MS) {
          stale = true;
        } else {
          const info = JSON.parse(fs.readFileSync(file, "utf8")) as { pid?: number };
          if (typeof info.pid === "number" && !pidAlive(info.pid)) stale = true;
        }
      } catch {
        stale = true; // unreadable/corrupt lock
      }
      if (stale) {
        try { fs.unlinkSync(file); } catch { /* raced */ }
        continue;
      }
      throw new SessionLockError(
        `Session ${sessionId} is already running in another process (lock: ${file}). ` +
        `Wait for it to finish or remove the lock if the process died.`
      );
    }
  }
  throw new SessionLockError(`Could not acquire lock for session ${sessionId}.`);
}

import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";
import { pidAlive } from "../runtime/session-lock.js";

/**
 * Single-writer lock for benchmark runs. Live runs share `benchmarks/results`
 * artifacts, so two concurrent benchmark processes corrupt each other's output
 * (and waste tokens). Lock lives in ignored `.deepforge/`, keyed by PID and
 * ownership token so a stale process cannot delete a newer owner's lock.
 */

const STALE_CORRUPT_MS = 10 * 60 * 1000;

export class BenchmarkLockError extends Error {}

interface BenchmarkLockInfo {
  pid: number;
  token: string;
  tag?: string;
  at: string;
}

export interface BenchmarkLock {
  release(): void;
}

function lockPath(repoRoot: string): string {
  return path.join(repoRoot, ".deepforge", "benchmark.lock");
}

function readLock(file: string): BenchmarkLockInfo | null {
  try {
    const parsed = JSON.parse(fs.readFileSync(file, "utf8")) as Partial<BenchmarkLockInfo>;
    if (typeof parsed.pid === "number" && typeof parsed.token === "string") {
      return parsed as BenchmarkLockInfo;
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

function reclaimStale(file: string): void {
  const trash = `${file}.reclaim-${process.pid}-${crypto.randomBytes(4).toString("hex")}`;
  try {
    fs.renameSync(file, trash);
  } catch {
    return;
  }
  const moved = readLock(trash);
  if (moved && pidAlive(moved.pid)) {
    try { fs.renameSync(trash, file); } catch { /* best effort restore */ }
    return;
  }
  try { fs.unlinkSync(trash); } catch { /* fine */ }
}

function releaseLock(file: string, token: string): void {
  try {
    const info = readLock(file);
    if (info && info.token === token) fs.unlinkSync(file);
  } catch { /* already gone or unreadable */ }
}

export function acquireBenchmarkLock(repoRoot: string, tag?: string): BenchmarkLock {
  const file = lockPath(repoRoot);
  fs.mkdirSync(path.dirname(file), { recursive: true });

  for (let attempt = 0; attempt < 4; attempt++) {
    const token = crypto.randomBytes(8).toString("hex");
    const info: BenchmarkLockInfo = { pid: process.pid, token, ...(tag ? { tag } : {}), at: new Date().toISOString() };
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
      const existing = readLock(file);
      if (existing && pidAlive(existing.pid)) {
        throw new BenchmarkLockError(
          `Benchmark already running (pid ${existing.pid}${existing.tag ? `, tag ${existing.tag}` : ""}).`
        );
      }
      if (!existing && fileAgeMs(file) <= STALE_CORRUPT_MS) {
        throw new BenchmarkLockError(`Benchmark lock ${file} is unreadable; inspect/remove it manually.`);
      }
      reclaimStale(file);
    }
  }
  throw new BenchmarkLockError(`Could not acquire benchmark lock ${file} after retries.`);
}

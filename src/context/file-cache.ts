import crypto from "node:crypto";

export interface FileCacheEntry {
  hash: string;
  content: string;
  summary: string;
  readAt: number;
}

export function hashContent(content: string | Buffer): string {
  return crypto.createHash("sha256").update(content).digest("hex");
}

/**
 * Session-only, read-only cache of file reads. A hit means the file content
 * hash is unchanged since the cached read; writes/patches invalidate entries.
 */
export class FileCache {
  private readonly entries = new Map<string, FileCacheEntry>();

  get(path: string, hash: string): FileCacheEntry | undefined {
    const entry = this.entries.get(path);
    return entry && entry.hash === hash ? entry : undefined;
  }

  set(path: string, content: string, summary = "", hash = hashContent(content), readAt = Date.now()): FileCacheEntry {
    const entry: FileCacheEntry = { hash, content, summary, readAt };
    this.entries.set(path, entry);
    return entry;
  }

  invalidate(path: string): void {
    this.entries.delete(path);
  }

  clear(): void {
    this.entries.clear();
  }

  has(path: string): boolean {
    return this.entries.has(path);
  }

  get size(): number {
    return this.entries.size;
  }
}

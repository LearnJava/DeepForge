import type { PermissionCategory } from "../types.js";

export type CacheLevel = "file" | "tool" | "context";

export const DEFAULT_CACHE_TTL_MS = 3_600_000;

export interface CacheEntry<T = string> {
  level: CacheLevel;
  key: string;
  value: T;
  hash: string;
  createdAt: number;
  expiresAt: number;
}

export interface CacheLevelStats {
  hits: number;
  misses: number;
  sets: number;
}

export interface CacheStats {
  hits: number;
  misses: number;
  sets: number;
  evictions: number;
  invalidations: number;
  byLevel: Record<CacheLevel, CacheLevelStats>;
}

export interface MultiLevelCacheOptions {
  /** Entry lifetime in ms (DEEPFORGE_CACHE_TTL_MS). */
  ttlMs?: number;
  /** Injectable clock for deterministic tests. */
  now?: () => number;
}

function emptyLevelStats(): Record<CacheLevel, CacheLevelStats> {
  return {
    file: { hits: 0, misses: 0, sets: 0 },
    tool: { hits: 0, misses: 0, sets: 0 },
    context: { hits: 0, misses: 0, sets: 0 }
  };
}

/**
 * Multi-level project cache for file content, read-only tool results and
 * context packs. Invalidation is hash-first: a lookup with a different hash
 * (e.g. edited file or changed workspace fingerprint) is a miss. Entries also
 * expire after ttlMs. Writes, commands and network tools are never cached.
 */
export class MultiLevelCache {
  private readonly entries = new Map<string, CacheEntry<unknown>>();
  private readonly ttlMs: number;
  private readonly now: () => number;
  private statsState: CacheStats = {
    hits: 0,
    misses: 0,
    sets: 0,
    evictions: 0,
    invalidations: 0,
    byLevel: emptyLevelStats()
  };

  constructor(options: MultiLevelCacheOptions = {}) {
    this.ttlMs = options.ttlMs ?? DEFAULT_CACHE_TTL_MS;
    this.now = options.now ?? Date.now;
  }

  private entryKey(level: CacheLevel, key: string): string {
    return `${level}:${key}`;
  }

  get<T>(level: CacheLevel, key: string, hash: string): T | undefined {
    const storageKey = this.entryKey(level, key);
    const entry = this.entries.get(storageKey);
    if (!entry) {
      this.statsState.misses++;
      this.statsState.byLevel[level].misses++;
      return undefined;
    }
    if (entry.expiresAt <= this.now()) {
      this.entries.delete(storageKey);
      this.statsState.evictions++;
      this.statsState.misses++;
      this.statsState.byLevel[level].misses++;
      return undefined;
    }
    if (entry.hash !== hash) {
      this.entries.delete(storageKey);
      this.statsState.invalidations++;
      this.statsState.misses++;
      this.statsState.byLevel[level].misses++;
      return undefined;
    }
    this.statsState.hits++;
    this.statsState.byLevel[level].hits++;
    return entry.value as T;
  }

  set<T>(level: CacheLevel, key: string, value: T, hash: string, ttlMs = this.ttlMs): void {
    const createdAt = this.now();
    this.entries.set(this.entryKey(level, key), {
      level,
      key,
      value,
      hash,
      createdAt,
      expiresAt: createdAt + ttlMs
    });
    this.statsState.sets++;
    this.statsState.byLevel[level].sets++;
  }

  /** Deletes one key, or every entry of a level when key is omitted. */
  invalidate(level: CacheLevel, key?: string): void {
    if (key !== undefined) {
      if (this.entries.delete(this.entryKey(level, key))) this.statsState.invalidations++;
      return;
    }
    const prefix = `${level}:`;
    for (const storageKey of [...this.entries.keys()]) {
      if (storageKey.startsWith(prefix)) {
        this.entries.delete(storageKey);
        this.statsState.invalidations++;
      }
    }
  }

  clear(): void {
    this.statsState.invalidations += this.entries.size;
    this.entries.clear();
  }

  stats(): CacheStats {
    return {
      ...this.statsState,
      byLevel: {
        file: { ...this.statsState.byLevel.file },
        tool: { ...this.statsState.byLevel.tool },
        context: { ...this.statsState.byLevel.context }
      }
    };
  }

  get size(): number {
    return this.entries.size;
  }
}

const NEVER_CACHED = new Set<PermissionCategory>(["write", "execute", "network", "destructive"]);

/** Only pure read tools are cacheable; mutations, commands and network are never cached. */
export function isCacheableTool(category: PermissionCategory, toolName?: string): boolean {
  if (category !== "read" || NEVER_CACHED.has(category)) return false;
  // update_task_state is declared read but mutates task state.
  return toolName !== "update_task_state";
}

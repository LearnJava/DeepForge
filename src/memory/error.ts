import {
  applyDecay,
  containsSecret,
  DEFAULT_DECAY_FACTOR,
  DEFAULT_DECAY_PERIOD_MS,
  loadMemoryFile,
  memoryFilePath,
  saveMemoryFile,
  type MemoryFile,
  type MemoryOptions
} from "./project.js";

export interface ErrorMemoryEntry {
  signature: string;
  fix: string;
  confidence: number;
  createdAt: number;
  lastUsedAt: number;
  uses: number;
}

/** Stable error signature: paths, numbers, timestamps and hex are normalized away. */
export function errorSignature(text: string): string {
  const normalized = text
    .split(/\r?\n/)
    .map(line => line.trim())
    .filter(line => line.length > 0)
    .slice(0, 6)
    .join("\n")
    .replace(/\b\d{4}-\d{2}-\d{2}[T ]\d{2}:\d{2}:\d{2}(?:\.\d+)?Z?\b/g, "<time>")
    .replace(/\b(?:[A-Za-z]:)?(?:[\w.-]+[\\/])+[\w.-]+/g, "<path>")
    .replace(/\b0x[0-9a-f]+\b/gi, "<hex>")
    .replace(/:\d+:\d+\b/g, ":<line>")
    .replace(/\b\d+\b/g, "<n>")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 240);
  return normalized || "unknown error";
}

function recordError(
  data: MemoryFile,
  errorText: string,
  fix: string,
  now: number
): ErrorMemoryEntry | undefined {
  const trimmedFix = fix.trim();
  if (!errorText.trim() || !trimmedFix) return undefined;
  if (containsSecret(errorText) || containsSecret(trimmedFix)) return undefined;
  const signature = errorSignature(errorText);
  const existing = data.errors.find(entry => entry.signature === signature);
  if (existing) {
    if (existing.fix === trimmedFix) return undefined;
    existing.fix = trimmedFix;
    existing.lastUsedAt = now;
    existing.uses += 1;
    existing.confidence = Math.min(1, existing.confidence + 0.05);
    data.updatedAt = now;
    return existing;
  }
  const entry: ErrorMemoryEntry = {
    signature,
    fix: trimmedFix,
    confidence: 1,
    createdAt: now,
    lastUsedAt: now,
    uses: 1
  };
  data.errors.push(entry);
  data.updatedAt = now;
  return entry;
}

export class ErrorMemory {
  private readonly filePath: string;
  private readonly decayPeriodMs: number;
  private readonly decayFactor: number;

  constructor(workspace: string, options: MemoryOptions = {}) {
    this.filePath = options.filePath ?? memoryFilePath(workspace);
    this.decayPeriodMs = options.decayPeriodMs ?? DEFAULT_DECAY_PERIOD_MS;
    this.decayFactor = options.decayFactor ?? DEFAULT_DECAY_FACTOR;
  }

  get path(): string {
    return this.filePath;
  }

  async remember(errorText: string, fix: string, now = Date.now()): Promise<ErrorMemoryEntry | undefined> {
    const data = await loadMemoryFile(this.filePath);
    const entry = recordError(data, errorText, fix, now);
    if (entry) await saveMemoryFile(this.filePath, data);
    return entry;
  }

  async rememberFailedAttempts(
    attempts: Array<{ reason: string; lesson: string }>,
    now = Date.now()
  ): Promise<ErrorMemoryEntry[]> {
    const data = await loadMemoryFile(this.filePath);
    const recorded: ErrorMemoryEntry[] = [];
    for (const attempt of attempts) {
      const entry = recordError(data, attempt.reason, attempt.lesson, now);
      if (entry) recorded.push(entry);
    }
    if (recorded.length) await saveMemoryFile(this.filePath, data);
    return recorded;
  }

  async lookup(errorText: string, now = Date.now()): Promise<ErrorMemoryEntry | undefined> {
    const data = await loadMemoryFile(this.filePath);
    const decayed = applyDecay(data.errors, now, this.decayPeriodMs, this.decayFactor);
    const signature = errorSignature(errorText);
    const entry = data.errors.find(item => item.signature === signature);
    if (!entry) {
      if (decayed) await saveMemoryFile(this.filePath, data);
      return undefined;
    }
    entry.lastUsedAt = now;
    entry.uses += 1;
    data.updatedAt = now;
    await saveMemoryFile(this.filePath, data);
    return entry;
  }

  async list(now = Date.now()): Promise<ErrorMemoryEntry[]> {
    const data = await loadMemoryFile(this.filePath);
    if (applyDecay(data.errors, now, this.decayPeriodMs, this.decayFactor)) {
      data.updatedAt = now;
      await saveMemoryFile(this.filePath, data);
    }
    return data.errors;
  }
}

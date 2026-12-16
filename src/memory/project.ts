import fs from "node:fs/promises";
import path from "node:path";
import type { Evidence, TaskState } from "../task/types.js";
import type { ErrorMemoryEntry } from "./error.js";

export const MEMORY_VERSION = 1 as const;
export const MEMORY_RELATIVE_PATH = ".deepforge/memory.json";
export const DEFAULT_DECAY_FACTOR = 0.95;
export const DEFAULT_DECAY_PERIOD_MS = 24 * 60 * 60 * 1000;

export interface MemoryFact {
  claim: string;
  evidenceId: string;
  confidence: number;
  createdAt: number;
  lastUsedAt: number;
  uses: number;
}

export interface MemoryFile {
  version: 1;
  facts: MemoryFact[];
  errors: ErrorMemoryEntry[];
  updatedAt: number;
}

const SECRET_PATTERNS: RegExp[] = [
  /\bsk-[A-Za-z0-9_-]{16,}\b/,
  /\b(?:[A-Z0-9_]*?(?:api[_-]?key|secret|token|password|passwd)|authorization)\s*[:=]\s*["']?[^\s"',;]{6,}/i,
  /\bBearer\s+[A-Za-z0-9._~+/-]{12,}/i,
  /-----BEGIN [A-Z ]*PRIVATE KEY-----/
];

/** True when text looks like it contains a credential; such text never enters memory. */
export function containsSecret(value: string): boolean {
  return SECRET_PATTERNS.some(pattern => pattern.test(value));
}

export function memoryFilePath(workspace: string): string {
  return path.join(workspace, MEMORY_RELATIVE_PATH);
}

export function emptyMemoryFile(): MemoryFile {
  return { version: MEMORY_VERSION, facts: [], errors: [], updatedAt: 0 };
}

function isMemoryFile(value: unknown): value is MemoryFile {
  if (!value || typeof value !== "object") return false;
  const file = value as Partial<MemoryFile>;
  return file.version === MEMORY_VERSION && Array.isArray(file.facts) && Array.isArray(file.errors);
}

export async function loadMemoryFile(filePath: string): Promise<MemoryFile> {
  let raw: string;
  try {
    raw = await fs.readFile(filePath, "utf8");
  } catch {
    return emptyMemoryFile();
  }
  try {
    const parsed = JSON.parse(raw) as unknown;
    return isMemoryFile(parsed) ? parsed : emptyMemoryFile();
  } catch {
    return emptyMemoryFile();
  }
}

export async function saveMemoryFile(filePath: string, data: MemoryFile): Promise<void> {
  await fs.mkdir(path.dirname(filePath), { recursive: true });
  const tmp = `${filePath}.tmp`;
  await fs.writeFile(tmp, JSON.stringify(data), "utf8");
  await fs.rename(tmp, filePath);
}

/** confidence *= factor for every full period of non-use since lastUsedAt. */
export function applyDecay<T extends { confidence: number; lastUsedAt: number }>(
  entries: T[],
  now: number,
  periodMs = DEFAULT_DECAY_PERIOD_MS,
  factor = DEFAULT_DECAY_FACTOR
): boolean {
  let changed = false;
  for (const entry of entries) {
    if (now <= entry.lastUsedAt) continue;
    const periods = Math.floor((now - entry.lastUsedAt) / periodMs);
    if (periods <= 0) continue;
    entry.confidence *= factor ** periods;
    entry.lastUsedAt += periods * periodMs;
    changed = true;
  }
  return changed;
}

/** Stores only TaskState.verifiedFacts whose evidenceId resolves in Evidence. */
export function recordVerifiedFactsInMemory(
  data: MemoryFile,
  state: TaskState,
  evidence: Evidence[],
  now = Date.now()
): MemoryFact[] {
  const knownEvidence = new Set(evidence.map(item => item.id));
  const recorded: MemoryFact[] = [];
  for (const fact of state.verifiedFacts) {
    const claim = fact.claim.trim();
    if (!claim || !fact.evidenceId || !knownEvidence.has(fact.evidenceId)) continue;
    if (containsSecret(claim)) continue;
    const existing = data.facts.find(item => item.claim === claim);
    if (existing) {
      if (existing.evidenceId !== fact.evidenceId) {
        existing.evidenceId = fact.evidenceId;
        existing.lastUsedAt = now;
        recorded.push(existing);
      }
      continue;
    }
    const entry: MemoryFact = {
      claim,
      evidenceId: fact.evidenceId,
      confidence: 1,
      createdAt: now,
      lastUsedAt: now,
      uses: 1
    };
    data.facts.push(entry);
    recorded.push(entry);
  }
  if (recorded.length) data.updatedAt = now;
  return recorded;
}

export function formatMemoryBlock(
  facts: MemoryFact[],
  errors: ErrorMemoryEntry[],
  maxChars = 2000
): string {
  const lines: string[] = [];
  if (facts.length) {
    lines.push("## Project memory (verified facts)");
    for (const fact of facts) {
      lines.push(`- ${fact.claim} (evidence ${fact.evidenceId}, confidence ${fact.confidence.toFixed(2)})`);
    }
  }
  if (errors.length) {
    lines.push("## Error memory (known fixes)");
    for (const error of errors) {
      lines.push(`- ${error.signature} -> ${error.fix} (confidence ${error.confidence.toFixed(2)})`);
    }
  }
  const text = lines.join("\n");
  if (!text) return "";
  return text.length > maxChars ? `${text.slice(0, maxChars)}\n...[memory truncated]` : text;
}

export interface MemoryOptions {
  filePath?: string;
  decayPeriodMs?: number;
  decayFactor?: number;
}

export class ProjectMemory {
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

  async rememberVerifiedFacts(
    state: TaskState,
    evidence: Evidence[],
    now = Date.now()
  ): Promise<MemoryFact[]> {
    const data = await loadMemoryFile(this.filePath);
    const recorded = recordVerifiedFactsInMemory(data, state, evidence, now);
    if (recorded.length) await saveMemoryFile(this.filePath, data);
    return recorded;
  }

  async list(now = Date.now()): Promise<MemoryFact[]> {
    const data = await loadMemoryFile(this.filePath);
    if (applyDecay(data.facts, now, this.decayPeriodMs, this.decayFactor)) {
      data.updatedAt = now;
      await saveMemoryFile(this.filePath, data);
    }
    return data.facts;
  }
}

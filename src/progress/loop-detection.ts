import { createHash } from "node:crypto";

export type LoopType = "identical" | "semantic" | "revisit" | "alternation" | "search_loop";

export interface LoopDetectionResult {
  type: LoopType;
  confidence: number;
  evidence: string[];
  /** At least two independent corroborating signals are required by the controller. */
  signals: string[];
  suggestedStrategy: string;
}

export interface LoopDetectionConfig {
  loopWindow: number;
  similarityThreshold: number;
  maxRevisitCount: number;
  repeatLimit: number;
}

export const DEFAULT_LOOP_DETECTION_CONFIG: LoopDetectionConfig = {
  loopWindow: 6,
  similarityThreshold: 0.8,
  maxRevisitCount: 3,
  repeatLimit: 3
};

export interface LoopObservation {
  name: string;
  args: string;
  output?: string;
  resultHash?: string;
  /** Content hash of the read file; resets the revisit counter when it changes. */
  fileHash?: string;
}

interface CallRecord {
  name: string;
  rawArgs: string;
  signature: string;
  normalized: string;
  path?: string;
  query?: string;
  range?: { offset?: number; limit?: number };
  resultHash: string;
}

interface SearchRecord {
  query: string;
  resultHash: string;
  newFiles: number;
  foundFiles: number;
}

// list_files is a directory listing, not a query search: including it made
// search_loop compare JSON args against search queries and report 0 new files.
const SEARCH_TOOLS = new Set(["search_text", "grep", "find_files", "glob"]);
const PRODUCTIVE_ALTERNATION_PAIRS = new Set(["read_file|search_text", "search_text|read_file"]);
const RANGE_KEYS = new Set(["offset", "limit", "start", "end"]);
const PATH_KEYS = new Set(["path", "file", "filePath", "directory", "dir"]);
const QUERY_KEYS = new Set(["query", "pattern", "text", "keywords"]);

function hashText(value: string): string {
  return createHash("sha1").update(value).digest("hex").slice(0, 16);
}

function stableStringify(value: unknown): string {
  if (value === null || typeof value !== "object") return JSON.stringify(value);
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(",")}]`;
  const obj = value as Record<string, unknown>;
  return `{${Object.keys(obj).sort().map(k => `${JSON.stringify(k)}:${stableStringify(obj[k])}`).join(",")}}`;
}

function parseArgs(raw: string): Record<string, unknown> | undefined {
  try {
    const parsed = JSON.parse(raw);
    return parsed && typeof parsed === "object" && !Array.isArray(parsed)
      ? parsed as Record<string, unknown>
      : undefined;
  } catch {
    return undefined;
  }
}

function normalizePath(value: string): string {
  return value
    .replace(/\\/g, "/")
    .replace(/^\.\//, "")
    .replace(/\/+/g, "/")
    .replace(/\/$/, "")
    .toLowerCase();
}

function tokenize(value: string): string[] {
  return value.toLowerCase().match(/[a-z0-9_]+/g) ?? [];
}

/** Percent of shared tokens (Jaccard) and normalized Levenshtein similarity. */
function similarity(a: string, b: string): number {
  if (a === b) return 1;
  if (!a.length || !b.length) return 0;
  const tokensA = new Set(tokenize(a));
  const tokensB = new Set(tokenize(b));
  let shared = 0;
  for (const token of tokensA) if (tokensB.has(token)) shared++;
  const union = tokensA.size + tokensB.size - shared;
  const overlap = union > 0 ? shared / union : 1;
  const distance = levenshtein(a, b);
  const edit = 1 - distance / Math.max(a.length, b.length);
  return Math.max(overlap, edit);
}

function levenshtein(a: string, b: string): number {
  if (a === b) return 0;
  if (!a.length) return b.length;
  if (!b.length) return a.length;
  let prev = Array.from({ length: b.length + 1 }, (_, i) => i);
  for (let i = 1; i <= a.length; i++) {
    const cur = [i];
    for (let j = 1; j <= b.length; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      cur[j] = Math.min(prev[j]! + 1, cur[j - 1]! + 1, prev[j - 1]! + cost);
    }
    prev = cur;
  }
  return prev[b.length]!;
}

function normalizeValue(value: unknown): unknown {
  if (typeof value === "string") {
    return value.trim().toLowerCase().replace(/\s+/g, " ");
  }
  if (Array.isArray(value)) return value.map(normalizeValue);
  if (value && typeof value === "object") {
    const out: Record<string, unknown> = {};
    for (const [key, nested] of Object.entries(value as Record<string, unknown>)) {
      if (RANGE_KEYS.has(key)) continue;
      if (PATH_KEYS.has(key) && typeof nested === "string") out[key] = normalizePath(nested);
      else if (QUERY_KEYS.has(key) && typeof nested === "string") {
        out[key] = tokenize(nested).sort().join(" ");
      } else out[key] = normalizeValue(nested);
    }
    return out;
  }
  return value;
}

function asPath(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  for (const key of PATH_KEYS) {
    const value = input[key];
    if (typeof value === "string") return normalizePath(value);
  }
  return undefined;
}

function asQuery(input: Record<string, unknown> | undefined): string | undefined {
  if (!input) return undefined;
  for (const key of QUERY_KEYS) {
    const value = input[key];
    if (typeof value === "string") return tokenize(value).sort().join(" ");
  }
  return undefined;
}

function asRange(input: Record<string, unknown> | undefined): CallRecord["range"] {
  if (!input) return undefined;
  const offset = typeof input.offset === "number" ? input.offset : undefined;
  const limit = typeof input.limit === "number" ? input.limit : undefined;
  if (offset === undefined && limit === undefined) return undefined;
  return { ...(offset !== undefined ? { offset } : {}), ...(limit !== undefined ? { limit } : {}) };
}

function rangesOverlap(a: CallRecord["range"], b: CallRecord["range"]): boolean {
  if (!a || !b) return true; // full-file read overlaps any range
  const startA = a.offset ?? 1;
  const endA = a.limit === undefined ? Number.POSITIVE_INFINITY : startA + a.limit - 1;
  const startB = b.offset ?? 1;
  const endB = b.limit === undefined ? Number.POSITIVE_INFINITY : startB + b.limit - 1;
  return startA <= endB && startB <= endA;
}

function extractFiles(output: string): string[] {
  const files = new Set<string>();
  for (const line of output.split("\n")) {
    const match = /^[> ]?\s*([^\s:][^:]*):\d+:/.exec(line);
    if (match?.[1]) files.add(normalizePath(match[1]));
  }
  return [...files];
}

/**
 * Detects five loop classes without embeddings:
 * identical calls, semantic near-duplicates, repeated exploration of an
 * unchanged file, A-B-A-B alternation and unproductive search loops.
 */
export class LoopDetector {
  private readonly config: LoopDetectionConfig;
  private readonly calls: CallRecord[] = [];
  private readonly identicalCounts = new Map<string, number>();
  private readonly fileReads = new Map<string, { hash: string; count: number }>();
  private readonly seenFiles = new Set<string>();
  private readonly searches: SearchRecord[] = [];

  constructor(config: Partial<LoopDetectionConfig> = {}, repeatLimit?: number) {
    this.config = {
      ...DEFAULT_LOOP_DETECTION_CONFIG,
      ...config,
      ...(repeatLimit !== undefined ? { repeatLimit } : {})
    };
  }

  observe(observation: LoopObservation): LoopDetectionResult | undefined {
    const rawArgs = observation.args;
    const parsed = parseArgs(rawArgs);
    const path = asPath(parsed);
    const query = asQuery(parsed);
    const range = asRange(parsed);
    const resultHash = observation.resultHash ?? hashText(observation.output ?? "");
    const normalizedArgs = JSON.stringify(normalizeValue(parsed ?? rawArgs));
    const signature = `${observation.name}:${parsed ? stableStringify(parsed) : rawArgs}`;
    const record: CallRecord = {
      name: observation.name,
      rawArgs,
      signature,
      normalized: `${observation.name} ${normalizedArgs}`,
      ...(path !== undefined ? { path } : {}),
      ...(query !== undefined ? { query } : {}),
      ...(range !== undefined ? { range } : {}),
      resultHash
    };

    if (observation.name === "read_file" && path) this.seenFiles.add(path);

    let result: LoopDetectionResult | undefined;
    const identicalKey = `${signature}\0${resultHash}`;
    const identicalCount = (this.identicalCounts.get(identicalKey) ?? 0) + 1;
    this.identicalCounts.set(identicalKey, identicalCount);
    if (identicalCount >= this.config.repeatLimit) {
      result = {
        type: "identical",
        confidence: 1,
        evidence: [`${observation.name} called identically ${identicalCount} time(s) with the same result`],
        signals: [`repeat-count>=${this.config.repeatLimit}`, "same-result-hash"],
        suggestedStrategy: "switch_tool"
      };
    }

    const sequence = [...this.calls.map(call => call.signature), signature];
    if (!result && sequence.length >= 4) {
      const [a, b, c, d] = sequence.slice(-4);
      if (a && b && c && d && a === c && b === d && a !== b) {
        const recent = [...this.calls.slice(-3), record];
        const pair = [...new Set(recent.map(item => item.name))].sort().join("|");
        const productiveReadSearch = PRODUCTIVE_ALTERNATION_PAIRS.has(pair);
        if (!productiveReadSearch) {
          result = {
            type: "alternation",
            confidence: 1,
            evidence: [`A-B-A-B alternation detected within window ${this.config.loopWindow}`],
            signals: ["pattern:a=c", "pattern:b=d", "distinct-calls"],
            suggestedStrategy: "record_lesson"
          };
        }
      }
    }

    if (!result) result = this.detectRevisit(observation, path, resultHash);
    if (!result) result = this.detectSemantic(record);
    if (!result && SEARCH_TOOLS.has(observation.name)) {
      result = this.detectSearchLoop(query ?? normalizedArgs, resultHash, observation.output ?? "");
    }

    this.calls.push(record);
    while (this.calls.length > Math.max(1, this.config.loopWindow)) this.calls.shift();
    return result;
  }

  private detectRevisit(
    observation: LoopObservation,
    path: string | undefined,
    resultHash: string
  ): LoopDetectionResult | undefined {
    if (observation.name !== "read_file" || !path) return undefined;
    const hash = observation.fileHash ?? resultHash;
    const previous = this.fileReads.get(path);
    const count = previous && previous.hash === hash ? previous.count + 1 : 1;
    this.fileReads.set(path, { hash, count });
    if (count <= this.config.maxRevisitCount) return undefined;
    return {
      type: "revisit",
      confidence: 1,
      evidence: [`${path} read ${count} time(s) without content change (max ${this.config.maxRevisitCount})`],
      signals: [`revisit-count>${this.config.maxRevisitCount}`, "unchanged-content-hash"],
      suggestedStrategy: "narrow_scope"
    };
  }

  private detectSemantic(record: CallRecord): LoopDetectionResult | undefined {
    for (let i = this.calls.length - 1; i >= 0; i--) {
      const previous = this.calls[i]!;
      if (previous.name !== record.name) continue;
      if (previous.rawArgs === record.rawArgs) continue;
      if (previous.path !== record.path) continue;
      if (record.name === "read_file" && record.path) {
        if (!rangesOverlap(previous.range, record.range)) continue;
        return {
          type: "semantic",
          confidence: 1,
          evidence: [`read_file ${record.path} repeated with overlapping range`],
          signals: ["same-path", "overlapping-range"],
          suggestedStrategy: "switch_tool"
        };
      }
      const left = record.query ?? record.normalized;
      const right = previous.query ?? previous.normalized;
      const score = similarity(left, right);
      if (score >= this.config.similarityThreshold) {
        return {
          type: "semantic",
          confidence: Number(score.toFixed(3)),
          evidence: [`similar call to ${record.name}: ${right} ~ ${left} (similarity ${score.toFixed(2)})`],
          signals: ["same-tool", `similarity>=${this.config.similarityThreshold}`],
          suggestedStrategy: "switch_tool"
        };
      }
    }
    return undefined;
  }

  private detectSearchLoop(
    query: string,
    resultHash: string,
    output: string
  ): LoopDetectionResult | undefined {
    const found = extractFiles(output);
    let newFiles = 0;
    for (const file of found) {
      if (!this.seenFiles.has(file)) {
        this.seenFiles.add(file);
        newFiles++;
      }
    }
    const current: SearchRecord = { query, resultHash, newFiles, foundFiles: found.length };
    const previous = this.searches[this.searches.length - 1];
    if (previous && previous.query !== current.query) {
      if (previous.resultHash === current.resultHash) {
        this.searches.push(current);
        return {
          type: "search_loop",
          confidence: 0.9,
          evidence: [`different queries "${previous.query}" and "${current.query}" returned identical results`],
          signals: ["different-queries", "identical-result-hash"],
          suggestedStrategy: "narrow_scope"
        };
      }
      // Zero new files across already-seen matches is productive exploration;
      // only searches that found no matches at all are a search loop.
      if (previous.newFiles === 0 && current.newFiles === 0 && previous.foundFiles === 0 && current.foundFiles === 0) {
        this.searches.push(current);
        return {
          type: "search_loop",
          confidence: 0.85,
          evidence: [`queries "${previous.query}" and "${current.query}" yielded 0 new files`],
          signals: ["different-queries", "zero-new-files"],
          suggestedStrategy: "narrow_scope"
        };
      }
    }
    this.searches.push(current);
    while (this.searches.length > Math.max(1, this.config.loopWindow)) this.searches.shift();
    return undefined;
  }
}

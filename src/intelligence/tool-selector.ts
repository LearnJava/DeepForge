import type { PermissionCategory } from "../types.js";
import { FileCache } from "../context/file-cache.js";
import type { SymbolEntry, SymbolIndex } from "./symbols.js";

export interface ToolSelectorOptions {
  fileCache?: FileCache;
  symbolIndex?: SymbolIndex;
  /** Max lines returned for a symbol-scoped read (default 80). */
  maxSymbolLines?: number;
}

export interface ToolSelectionRequest {
  /** File to read (for read/summary/symbol requests). */
  path?: string;
  /** Directory to list (for list requests). */
  directory?: string;
  /** Text query (for search requests). */
  query?: string;
  /** Symbol name to narrow a file read to its definition range. */
  symbol?: string;
  /** Ask for a cached/symbol summary instead of the full file. */
  summary?: boolean;
  /** Explicitly request the full file. */
  full?: boolean;
  /** Current content hash; enables the session file-cache check. */
  hash?: string;
}

export interface ToolSelection {
  tool: "read_file" | "search_text" | "list_files";
  scope: "symbol" | "summary" | "full" | "search" | "list";
  args: Record<string, unknown>;
  reason: string;
  /** Present when scope is "summary". */
  summary?: string;
}

export interface ToolSelector {
  /**
   * True only when a read may proceed: no unchanged session-cache entry
   * exists for the path/hash pair. An unchanged file is not re-read.
   */
  shouldReread(path: string, hash: string): boolean;
  /** Chooses the narrowest sufficient tool for the request. */
  select(request: ToolSelectionRequest): ToolSelection;
  /** Side-effecting tools are never auto-repeated/retried. */
  canAutoRetry(toolName: string, category: PermissionCategory): boolean;
}

const READ_ONLY_TOOLS = new Set(["read_file", "search_text", "list_files"]);

function normalizePath(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function fileSummary(path: string, symbols: SymbolEntry[]): string {
  const lines = symbols
    .filter(symbol => normalizePath(symbol.file) === normalizePath(path))
    .sort((a, b) => a.line - b.line)
    .map(symbol => `${symbol.kind} ${symbol.name} (line ${symbol.line})`);
  return `${path}: ${lines.length ? lines.join(", ") : "no indexed symbols"}`;
}

export function createToolSelector(options: ToolSelectorOptions = {}): ToolSelector {
  const fileCache = options.fileCache ?? new FileCache();
  const symbolIndex = options.symbolIndex;
  const maxSymbolLines = options.maxSymbolLines ?? 80;

  const shouldReread = (path: string, hash: string): boolean => {
    const normalized = normalizePath(path);
    return ![path, normalized].some(candidate => fileCache.get(candidate, hash) !== undefined);
  };

  return {
    shouldReread,

    select(request: ToolSelectionRequest): ToolSelection {
      if (request.directory !== undefined) {
        const dir = request.directory || ".";
        return {
          tool: "list_files",
          scope: "list",
          args: { path: dir },
          reason: "directory listing is the narrowest sufficient tool"
        };
      }
      if (request.query !== undefined) {
        return {
          tool: "search_text",
          scope: "search",
          args: {
            query: request.query,
            ...(request.path ? { path: request.path } : {})
          },
          reason: "text search avoids reading whole files"
        };
      }
      const path = request.path;
      if (!path) {
        throw new Error("ToolSelector.select requires path, directory, or query.");
      }
      const normalized = normalizePath(path);

      if (!request.full && request.symbol && symbolIndex) {
        const entry = symbolIndex
          .find(request.symbol)
          .filter(candidate => normalizePath(candidate.file) === normalized)
          .sort((a, b) => a.line - b.line)[0];
        if (entry) {
          return {
            tool: "read_file",
            scope: "symbol",
            args: { path, offset: entry.line, limit: maxSymbolLines },
            reason: `symbol ${request.symbol} is indexed at ${normalized}:${entry.line}`
          };
        }
      }

      if (!request.full) {
        const cached = request.hash !== undefined
          ? fileCache.get(path, request.hash) ?? fileCache.get(normalized, request.hash)
          : undefined;
        if (cached) {
          return {
            tool: "read_file",
            scope: "summary",
            args: { path },
            reason: "file unchanged in session cache; reuse cached summary",
            summary: cached.summary || fileSummary(path, symbolsInFile(symbolIndex, normalized))
          };
        }
        if (request.summary) {
          return {
            tool: "read_file",
            scope: "summary",
            args: { path },
            reason: "summary requested instead of full file",
            summary: fileSummary(path, symbolsInFile(symbolIndex, normalized))
          };
        }
      }

      return {
        tool: "read_file",
        scope: "full",
        args: { path },
        reason: "full file read is required for an unfiltered request"
      };
    },

    canAutoRetry(toolName: string, category: PermissionCategory): boolean {
      return category === "read" && READ_ONLY_TOOLS.has(toolName);
    }
  };
}

function symbolsInFile(symbolIndex: SymbolIndex | undefined, normalizedPath: string): SymbolEntry[] {
  if (!symbolIndex) return [];
  return symbolIndex.list().filter(entry => normalizePath(entry.file) === normalizedPath);
}

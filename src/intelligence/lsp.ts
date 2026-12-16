import { spawn, type ChildProcessWithoutNullStreams } from "node:child_process";
import fs from "node:fs/promises";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { createSymbolIndex, type SymbolEntry, type SymbolIndex, type SymbolKind } from "./symbols.js";

export interface LspPosition {
  line: number;
  character: number;
}

export interface LspRange {
  start: LspPosition;
  end: LspPosition;
}

export interface LspLocation {
  uri: string;
  range: LspRange;
}

export interface LspDiagnostic {
  range: LspRange;
  severity?: number;
  code?: string | number;
  source?: string;
  message: string;
}

export interface LspProviderOptions {
  workspaceRoot: string;
  /** DEEPFORGE_INTELLIGENCE_LSP_ENABLED (default false). */
  enabled?: boolean;
  /** DEEPFORGE_INTELLIGENCE_ENABLED (default true). */
  intelligenceEnabled?: boolean;
  serverCommand?: string;
  serverArgs?: string[];
  requestTimeoutMs?: number;
  symbolIndex?: SymbolIndex;
}

export interface LspProvider {
  readonly workspaceRoot: string;
  start(): Promise<boolean>;
  isAvailable(): boolean;
  request(method: string, params?: unknown): Promise<unknown>;
  definition(file: string, position: LspPosition): Promise<LspLocation[]>;
  references(file: string, position: LspPosition): Promise<LspLocation[]>;
  hover(file: string, position: LspPosition): Promise<string | null>;
  diagnostics(file: string): Promise<LspDiagnostic[]>;
  documentSymbol(file: string): Promise<SymbolEntry[]>;
  findSymbol(name: string): Promise<SymbolEntry[]>;
  dispose(): Promise<void>;
}

/** The only textDocument requests this provider may issue. */
export const READ_ONLY_LSP_METHODS = [
  "textDocument/definition",
  "textDocument/references",
  "textDocument/hover",
  "textDocument/diagnostic",
  "textDocument/documentSymbol"
] as const;

export type ReadOnlyLspMethod = (typeof READ_ONLY_LSP_METHODS)[number];

const READ_ONLY_SET = new Set<string>(READ_ONLY_LSP_METHODS);

export function isReadOnlyLspMethod(method: string): method is ReadOnlyLspMethod {
  return READ_ONLY_SET.has(method);
}

const LSP_KIND_MAP: Record<number, SymbolKind> = {
  2: "mod",
  5: "class",
  6: "fn",
  10: "enum",
  11: "interface",
  12: "function",
  13: "variable",
  14: "variable",
  23: "struct",
  26: "type"
};

function normalizeFile(file: string): string {
  return file.replace(/\\/g, "/").replace(/^\.\//, "");
}

function normalizeUri(uri: string): string {
  try {
    return normalizeFile(fileURLToPath(uri));
  } catch {
    return uri;
  }
}

function toLocation(entry: SymbolEntry, workspaceRoot: string): LspLocation {
  const line = Math.max(0, entry.line - 1);
  const abs = path.isAbsolute(entry.file) ? entry.file : path.join(workspaceRoot, entry.file);
  return {
    uri: pathToFileURL(abs).toString(),
    range: {
      start: { line, character: 0 },
      end: { line, character: entry.name.length }
    }
  };
}

function normalizeLocations(result: unknown): LspLocation[] {
  if (!result) return [];
  const items = Array.isArray(result) ? result : [result];
  const out: LspLocation[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const uri = typeof raw.uri === "string" ? raw.uri : typeof raw.targetUri === "string" ? raw.targetUri : null;
    const range = (raw.range ?? raw.targetSelectionRange ?? raw.targetRange) as LspRange | undefined;
    if (uri && range) out.push({ uri, range });
  }
  return out;
}

function transformRange(range: LspRange): LspRange {
  return {
    start: { line: range.start.line, character: range.start.character },
    end: { line: range.end.line, character: range.end.character }
  };
}

function normalizeDiagnostics(result: unknown): LspDiagnostic[] {
  if (!result || typeof result !== "object") return [];
  const items = (result as { items?: unknown }).items;
  if (!Array.isArray(items)) return [];
  const out: LspDiagnostic[] = [];
  for (const item of items) {
    if (!item || typeof item !== "object") continue;
    const raw = item as Record<string, unknown>;
    const range = raw.range as LspRange | undefined;
    if (!range || typeof raw.message !== "string") continue;
    out.push({
      range: transformRange(range),
      ...(typeof raw.severity === "number" ? { severity: raw.severity } : {}),
      ...(typeof raw.code === "string" || typeof raw.code === "number" ? { code: raw.code } : {}),
      ...(typeof raw.source === "string" ? { source: raw.source } : {}),
      message: raw.message
    });
  }
  return out;
}

function markupText(content: unknown): string | null {
  if (typeof content === "string") return content || null;
  if (Array.isArray(content)) {
    const parts = content.map(part => markupText(part)).filter((part): part is string => Boolean(part));
    return parts.length ? parts.join("\n") : null;
  }
  if (content && typeof content === "object") {
    const value = (content as { value?: unknown }).value;
    if (typeof value === "string") return value || null;
  }
  return null;
}

function normalizeHover(result: unknown): string | null {
  if (typeof result === "string") return result || null;
  if (!result || typeof result !== "object") return null;
  return markupText((result as { contents?: unknown }).contents);
}

interface RawLspSymbol {
  name?: unknown;
  kind?: unknown;
  range?: LspRange;
  selectionRange?: LspRange;
  location?: { uri?: string; range?: LspRange };
  children?: unknown;
}

function normalizeDocumentSymbols(result: unknown, file: string): SymbolEntry[] {
  if (!Array.isArray(result)) return [];
  const out: SymbolEntry[] = [];
  const fallbackUri = pathToFileURL(file).toString();
  const walk = (items: unknown[], parentFile: string): void => {
    for (const item of items) {
      if (!item || typeof item !== "object") continue;
      const raw = item as RawLspSymbol;
      if (typeof raw.name !== "string") continue;
      const uri = raw.location?.uri ?? fallbackUri;
      const range = raw.location?.range ?? raw.selectionRange ?? raw.range;
      const line = range ? range.start.line + 1 : 1;
      const kind = typeof raw.kind === "number" ? LSP_KIND_MAP[raw.kind] ?? "variable" : "variable";
      out.push({
        name: raw.name,
        kind,
        file: parentFile || normalizeUri(uri),
        line,
        exported: false,
        dependencies: [],
        usedBy: []
      });
      if (Array.isArray(raw.children)) walk(raw.children, parentFile || normalizeUri(uri));
    }
  };
  walk(result, normalizeFile(file));
  return out;
}

interface PendingRequest {
  resolve: (value: unknown) => void;
  reject: (error: Error) => void;
  timer: NodeJS.Timeout;
}

class LspProviderImpl implements LspProvider {
  readonly workspaceRoot: string;
  private readonly enabled: boolean;
  private readonly intelligenceEnabled: boolean;
  private readonly serverCommand: string;
  private readonly serverArgs: string[];
  private readonly requestTimeoutMs: number;
  private readonly suppliedIndex: SymbolIndex | undefined;

  private child: ChildProcessWithoutNullStreams | undefined;
  private available = false;
  private starting: Promise<boolean> | undefined;
  private nextId = 1;
  private buffer = Buffer.alloc(0);
  private readonly pending = new Map<number, PendingRequest>();
  private readonly opened = new Set<string>();
  private readonly publishedDiagnostics = new Map<string, LspDiagnostic[]>();
  private indexPromise: Promise<{ index: SymbolIndex; entries: SymbolEntry[] }> | undefined;

  constructor(options: LspProviderOptions) {
    this.workspaceRoot = path.resolve(options.workspaceRoot);
    this.enabled = options.enabled ?? false;
    this.intelligenceEnabled = options.intelligenceEnabled ?? true;
    this.serverCommand = options.serverCommand ?? "rust-analyzer";
    this.serverArgs = options.serverArgs ?? [];
    this.requestTimeoutMs = options.requestTimeoutMs ?? 5000;
    this.suppliedIndex = options.symbolIndex;
  }

  async start(): Promise<boolean> {
    if (this.available) return true;
    if (this.starting) return this.starting;
    const attempt = this.doStart();
    this.starting = attempt;
    try {
      return await attempt;
    } finally {
      this.starting = undefined;
    }
  }

  private async doStart(): Promise<boolean> {
    if (!this.enabled || !this.intelligenceEnabled) return false;
    try {
      const child = spawn(this.serverCommand, this.serverArgs, {
        cwd: this.workspaceRoot,
        stdio: ["pipe", "pipe", "pipe"],
        windowsHide: true
      });
      this.child = child;
      child.stdin.on("error", () => {});
      child.stderr.on("data", () => {});
      child.stdout.on("data", (chunk: Buffer) => this.onData(chunk));
      child.on("error", () => this.handleExit());
      child.on("exit", () => this.handleExit());
      await this.sendInternal("initialize", {
        processId: process.pid,
        rootUri: pathToFileURL(this.workspaceRoot).toString(),
        workspaceFolders: [
          { uri: pathToFileURL(this.workspaceRoot).toString(), name: path.basename(this.workspaceRoot) }
        ],
        capabilities: {
          workspace: {
            applyEdit: false,
            workspaceEdit: { documentChanges: false, resourceOperations: [] }
          },
          textDocument: {
            definition: { linkSupport: true },
            references: {},
            hover: { contentFormat: ["plaintext", "markdown"] },
            diagnostic: {},
            documentSymbol: { hierarchicalDocumentSymbolSupport: true }
          }
        }
      });
      this.notifyInternal("initialized", {});
      this.available = true;
      return true;
    } catch {
      this.stopChild();
      this.available = false;
      return false;
    }
  }

  isAvailable(): boolean {
    return this.available;
  }

  async request(method: string, params?: unknown): Promise<unknown> {
    if (!isReadOnlyLspMethod(method)) {
      throw new Error(`LSP provider is read-only; method not allowed: ${method}`);
    }
    if (!this.available) throw new Error("LSP server is unavailable");
    const doc = params && typeof params === "object" ? (params as { textDocument?: { uri?: unknown } }).textDocument : undefined;
    if (doc && typeof doc.uri === "string") await this.ensureOpenUri(doc.uri);
    return this.sendInternal(method, params ?? null);
  }

  private async withFallback<T>(file: string, lspCall: () => Promise<T>, fallback: () => Promise<T>): Promise<T> {
    if (!this.available || !/\.rs$/i.test(file)) return fallback();
    try {
      return await lspCall();
    } catch {
      return fallback();
    }
  }

  async definition(file: string, position: LspPosition): Promise<LspLocation[]> {
    const uri = this.fileUri(file);
    return this.withFallback(
      file,
      async () =>
        normalizeLocations(
          await this.request("textDocument/definition", {
            textDocument: { uri },
            position
          })
        ),
      () => this.fallbackDefinition(file, position)
    );
  }

  async references(file: string, position: LspPosition): Promise<LspLocation[]> {
    const uri = this.fileUri(file);
    return this.withFallback(
      file,
      async () =>
        normalizeLocations(
          await this.request("textDocument/references", {
            textDocument: { uri },
            position,
            context: { includeDeclaration: true }
          })
        ),
      () => this.fallbackReferences(file, position)
    );
  }

  async hover(file: string, position: LspPosition): Promise<string | null> {
    const uri = this.fileUri(file);
    return this.withFallback(
      file,
      async () =>
        normalizeHover(
          await this.request("textDocument/hover", {
            textDocument: { uri },
            position
          })
        ),
      () => this.fallbackHover(file, position)
    );
  }

  async diagnostics(file: string): Promise<LspDiagnostic[]> {
    const uri = this.fileUri(file);
    return this.withFallback(
      file,
      async () => {
        try {
          const result = await this.request("textDocument/diagnostic", { textDocument: { uri } });
          return normalizeDiagnostics(result);
        } catch {
          return this.publishedDiagnostics.get(uri) ?? [];
        }
      },
      async () => []
    );
  }

  async documentSymbol(file: string): Promise<SymbolEntry[]> {
    const uri = this.fileUri(file);
    return this.withFallback(
      file,
      async () => normalizeDocumentSymbols(await this.request("textDocument/documentSymbol", { textDocument: { uri } }), file),
      () => this.fallbackDocumentSymbol(file)
    );
  }

  async findSymbol(name: string): Promise<SymbolEntry[]> {
    const { index } = await this.loadIndex();
    return index.find(name);
  }

  private fileUri(file: string): string {
    const abs = path.isAbsolute(file) ? file : path.join(this.workspaceRoot, file);
    return pathToFileURL(path.resolve(abs)).toString();
  }

  private async ensureOpenUri(uri: string): Promise<void> {
    if (this.opened.has(uri)) return;
    let text: string;
    try {
      text = await fs.readFile(fileURLToPath(uri), "utf8");
    } catch {
      return;
    }
    this.opened.add(uri);
    this.notifyInternal("textDocument/didOpen", {
      textDocument: { uri, languageId: "rust", version: 1, text }
    });
  }

  private loadIndex(): Promise<{ index: SymbolIndex; entries: SymbolEntry[] }> {
    if (!this.indexPromise) {
      this.indexPromise = (async () => {
        const index = this.suppliedIndex ?? createSymbolIndex();
        const entries = await index.build(this.workspaceRoot);
        return { index, entries };
      })();
    }
    return this.indexPromise;
  }

  private async symbolAt(file: string, position: LspPosition): Promise<SymbolEntry | null> {
    const { entries } = await this.loadIndex();
    const target = normalizeFile(file);
    const inFile = entries
      .filter(entry => normalizeFile(entry.file) === target)
      .sort((a, b) => a.line - b.line);
    const line = position.line + 1;
    const preceding = inFile.filter(entry => entry.line <= line);
    return preceding[preceding.length - 1] ?? null;
  }

  // shortcut: LSP serves Rust files first; TS files fall back to SymbolIndex until a TS server is added.
  private async fallbackDefinition(file: string, position: LspPosition): Promise<LspLocation[]> {
    const target = await this.symbolAt(file, position);
    if (!target) return [];
    const { entries } = await this.loadIndex();
    const sameName = entries.filter(entry => entry.name === target.name);
    const sameKind = sameName.filter(entry => entry.kind === target.kind);
    return (sameKind.length ? sameKind : sameName).map(entry => toLocation(entry, this.workspaceRoot));
  }

  private async fallbackReferences(file: string, position: LspPosition): Promise<LspLocation[]> {
    const target = await this.symbolAt(file, position);
    if (!target) return [];
    const { index } = await this.loadIndex();
    const seen = new Set<string>();
    const out: LspLocation[] = [];
    for (const entry of index.getDependents(target.name)) {
      const key = `${entry.file}:${entry.line}:${entry.name}`;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(toLocation(entry, this.workspaceRoot));
    }
    return out;
  }

  private async fallbackHover(file: string, position: LspPosition): Promise<string | null> {
    const target = await this.symbolAt(file, position);
    if (!target) return null;
    return `${target.kind} ${target.name} (${target.file}:${target.line})`;
  }

  private async fallbackDocumentSymbol(file: string): Promise<SymbolEntry[]> {
    const { entries } = await this.loadIndex();
    const target = normalizeFile(file);
    return entries.filter(entry => normalizeFile(entry.file) === target);
  }

  private sendInternal(method: string, params: unknown, timeoutMs = this.requestTimeoutMs): Promise<unknown> {
    if (!this.child) return Promise.reject(new Error("LSP server is unavailable"));
    const id = this.nextId++;
    return new Promise((resolve, reject) => {
      const timer = setTimeout(() => {
        this.pending.delete(id);
        reject(new Error(`LSP request timed out: ${method}`));
      }, timeoutMs);
      timer.unref?.();
      this.pending.set(id, { resolve, reject, timer });
      try {
        this.writeMessage({ jsonrpc: "2.0", id, method, params });
      } catch (error) {
        clearTimeout(timer);
        this.pending.delete(id);
        reject(error instanceof Error ? error : new Error(String(error)));
      }
    });
  }

  private notifyInternal(method: string, params: unknown): void {
    if (!this.child) return;
    try {
      this.writeMessage({ jsonrpc: "2.0", method, params });
    } catch {
      // Notifications are best-effort; the exit handler flips availability.
    }
  }

  private writeMessage(payload: unknown): void {
    if (!this.child) throw new Error("LSP server is unavailable");
    const body = Buffer.from(JSON.stringify(payload), "utf8");
    const header = Buffer.from(`Content-Length: ${body.length}\r\n\r\n`, "ascii");
    this.child.stdin.write(Buffer.concat([header, body]));
  }

  private onData(chunk: Buffer): void {
    this.buffer = Buffer.concat([this.buffer, chunk]);
    while (true) {
      const headerEnd = this.buffer.indexOf("\r\n\r\n");
      if (headerEnd === -1) return;
      const header = this.buffer.subarray(0, headerEnd).toString("utf8");
      const match = /Content-Length:\s*(\d+)/i.exec(header);
      const start = headerEnd + 4;
      if (!match) {
        this.buffer = this.buffer.subarray(start);
        continue;
      }
      const length = Number(match[1]);
      if (this.buffer.length < start + length) return;
      const body = this.buffer.subarray(start, start + length).toString("utf8");
      this.buffer = this.buffer.subarray(start + length);
      let message: unknown;
      try {
        message = JSON.parse(body);
      } catch {
        continue;
      }
      this.handleMessage(message);
    }
  }

  private handleMessage(message: unknown): void {
    if (!message || typeof message !== "object") return;
    const msg = message as Record<string, unknown>;
    if (typeof msg.method === "string" && msg.id !== undefined) {
      // Server-initiated requests (e.g. workspace/applyEdit) are rejected: never edit the workspace.
      try {
        this.writeMessage({
          jsonrpc: "2.0",
          id: msg.id,
          error: { code: -32601, message: `Read-only LSP provider rejects method: ${msg.method}` }
        });
      } catch {
        // ignored; exit handler marks unavailable
      }
      return;
    }
    if (typeof msg.method === "string" && msg.id === undefined) {
      if (msg.method === "textDocument/publishDiagnostics") {
        const params = msg.params as { uri?: unknown; diagnostics?: unknown } | undefined;
        if (params && typeof params.uri === "string") {
          this.publishedDiagnostics.set(params.uri, normalizeDiagnostics({ items: params.diagnostics }));
        }
      }
      return;
    }
    if (typeof msg.id !== "number") return;
    const pending = this.pending.get(msg.id);
    if (!pending) return;
    this.pending.delete(msg.id);
    clearTimeout(pending.timer);
    if (msg.error && typeof msg.error === "object") {
      const text = (msg.error as { message?: unknown }).message;
      pending.reject(new Error(typeof text === "string" ? text : "LSP request failed"));
      return;
    }
    pending.resolve(msg.result);
  }

  private handleExit(): void {
    this.available = false;
    const pending = [...this.pending.values()];
    this.pending.clear();
    for (const item of pending) {
      clearTimeout(item.timer);
      item.reject(new Error("LSP server unavailable"));
    }
    this.child = undefined;
  }

  private stopChild(): void {
    const child = this.child;
    this.handleExit();
    if (child) {
      try {
        child.kill();
      } catch {
        // already gone
      }
    }
  }

  async dispose(): Promise<void> {
    const child = this.child;
    if (child && this.available) {
      try {
        await this.sendInternal("shutdown", null, 200);
      } catch {
        // best-effort shutdown
      }
      this.notifyInternal("exit", undefined);
    }
    this.stopChild();
    providers.delete(this.workspaceRoot);
  }
}

const providers = new Map<string, LspProviderImpl>();

/**
 * Returns the single LSP provider for a workspace. One server per workspace;
 * resolve with `dispose()` when the session ends.
 */
export function createLspProvider(options: LspProviderOptions): LspProvider {
  const key = path.resolve(options.workspaceRoot);
  const existing = providers.get(key);
  if (existing) return existing;
  const provider = new LspProviderImpl(options);
  providers.set(key, provider);
  return provider;
}

export function createLspProviderFromConfig(
  workspaceRoot: string,
  config: { enabled: boolean; lspEnabled: boolean },
  extras: Omit<LspProviderOptions, "workspaceRoot" | "enabled" | "intelligenceEnabled"> = {}
): LspProvider {
  return createLspProvider({
    workspaceRoot,
    enabled: config.lspEnabled,
    intelligenceEnabled: config.enabled,
    ...extras
  });
}

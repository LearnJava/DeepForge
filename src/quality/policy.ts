import path from "node:path";

export const DEFAULT_FORBIDDEN_PATHS = [".git", ".env"];

export interface PolicyConfig {
  /** Paths/globs that may never be written. Default: [".git", ".env"]. */
  forbiddenPaths?: string[];
  /** When set, writes are allowed only for paths matching one of these entries. */
  allowedPaths?: string[];
  /** When set, commands are allowed only when matching one of these exact strings/globs. */
  allowedCommands?: string[];
}

export type PolicyViolationKind = "path" | "command";

export type PolicyDecision =
  | { allowed: true }
  | { allowed: false; kind: PolicyViolationKind; target: string; reason: string };

function hasGlob(value: string): boolean {
  return /[*?]/.test(value);
}

function globToRegExp(glob: string, starMatchesSlash: boolean): RegExp {
  let source = "";
  for (let i = 0; i < glob.length; i++) {
    const ch = glob[i]!;
    if (ch === "*") {
      if (glob[i + 1] === "*") {
        i++;
        if (glob[i + 1] === "/") {
          i++;
          source += "(?:.*/)?";
        } else {
          source += ".*";
        }
      } else {
        source += starMatchesSlash ? ".*" : "[^/]*";
      }
    } else if (ch === "?") {
      source += starMatchesSlash ? "." : "[^/]";
    } else {
      source += /[.+^${}()|[\]\\]/.test(ch) ? `\\${ch}` : ch;
    }
  }
  return new RegExp(`^${source}$`);
}

function normalizeEntry(entry: string): string {
  let clean = entry.replace(/\\/g, "/").trim();
  while (clean.startsWith("./")) clean = clean.slice(2);
  clean = clean.replace(/\/+$/, "");
  return clean;
}

function normalizePath(raw: string, workspace?: string): string {
  let value = raw;
  if (workspace && path.isAbsolute(value)) value = path.relative(workspace, value);
  value = value.replace(/\\/g, "/");
  value = path.posix.normalize(value);
  while (value.startsWith("./")) value = value.slice(2);
  return value.replace(/\/+$/, "");
}

function matchesPath(entry: string, target: string, mode: "forbidden" | "allowed"): boolean {
  const clean = normalizeEntry(entry);
  if (!clean) return false;
  if (hasGlob(clean)) {
    const regex = globToRegExp(clean, false);
    if (regex.test(target)) return true;
    if (!clean.includes("/")) {
      const base = target.slice(target.lastIndexOf("/") + 1);
      return regex.test(base);
    }
    return false;
  }
  if (target === clean || target.startsWith(`${clean}/`)) return true;
  // A bare forbidden name applies at any depth (e.g. "sub/.git/config").
  if (mode === "forbidden" && !clean.includes("/")) return target.split("/").includes(clean);
  return false;
}

function matchesCommand(entry: string, command: string): boolean {
  const clean = entry.trim().replace(/\s+/g, " ");
  if (!clean) return false;
  if (hasGlob(clean)) return globToRegExp(clean, true).test(command);
  return command === clean;
}

/**
 * Side-effect policy checked by the runtime before every write/command call.
 * It sits on top of the permission gate (not a sandbox): forbidden paths and
 * allowlists block the call before an approval prompt or execution happens.
 */
export class SideEffectPolicy {
  private readonly forbiddenPaths: string[];
  private readonly allowedPaths: string[] | undefined;
  private readonly allowedCommands: string[] | undefined;

  constructor(config: PolicyConfig = {}) {
    this.forbiddenPaths = config.forbiddenPaths ?? DEFAULT_FORBIDDEN_PATHS;
    this.allowedPaths = config.allowedPaths;
    this.allowedCommands = config.allowedCommands;
  }

  checkPath(filePath: string, workspace?: string): PolicyDecision {
    const target = normalizePath(filePath, workspace);
    for (const entry of this.forbiddenPaths) {
      if (matchesPath(entry, target, "forbidden")) {
        return {
          allowed: false,
          kind: "path",
          target,
          reason: `path "${target}" matches forbidden path "${entry}"`
        };
      }
    }
    if (this.allowedPaths !== undefined && !this.allowedPaths.some(entry => matchesPath(entry, target, "allowed"))) {
      return {
        allowed: false,
        kind: "path",
        target,
        reason: `path "${target}" is not allowed by allowedPaths`
      };
    }
    return { allowed: true };
  }

  checkCommand(command: string): PolicyDecision {
    const normalized = command.trim().replace(/\s+/g, " ");
    if (this.allowedCommands !== undefined && !this.allowedCommands.some(entry => matchesCommand(entry, normalized))) {
      return {
        allowed: false,
        kind: "command",
        target: normalized,
        reason: `command "${normalized}" is not allowed by allowedCommands`
      };
    }
    return { allowed: true };
  }

  checkToolCall(toolName: string, args: unknown, workspace?: string): PolicyDecision {
    if (!args || typeof args !== "object") return { allowed: true };
    if (toolName === "write_file") {
      const filePath = (args as { path?: unknown }).path;
      return typeof filePath === "string" ? this.checkPath(filePath, workspace) : { allowed: true };
    }
    if (toolName === "apply_patch") {
      const edits = (args as { edits?: unknown }).edits;
      if (Array.isArray(edits)) {
        for (const edit of edits) {
          const filePath = edit && typeof edit === "object" ? (edit as { path?: unknown }).path : undefined;
          if (typeof filePath !== "string") continue;
          const decision = this.checkPath(filePath, workspace);
          if (!decision.allowed) return decision;
        }
      }
      return { allowed: true };
    }
    if (toolName === "run_command") {
      const command = (args as { command?: unknown }).command;
      return typeof command === "string" ? this.checkCommand(command) : { allowed: true };
    }
    return { allowed: true };
  }
}

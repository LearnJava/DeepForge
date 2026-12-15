import fs from "node:fs/promises";
import path from "node:path";

/**
 * Resolves a workspace-relative path and guarantees the result stays inside
 * the workspace. Uses realpath on the deepest existing ancestor so symlink
 * escapes are rejected even when the final component does not exist yet.
 */
export async function resolveInside(workspace: string, requested: string): Promise<string> {
  const root = path.resolve(workspace);
  const target = path.resolve(root, requested);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path escapes the workspace: ${requested}`);
  }

  // Find the deepest existing ancestor, then re-append the missing tail.
  const tail: string[] = [];
  let ancestor = target;
  let realAncestor: string;
  for (;;) {
    try {
      realAncestor = await fs.realpath(ancestor);
      break;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT") throw error;
      const parent = path.dirname(ancestor);
      if (parent === ancestor) throw error;
      tail.unshift(path.basename(ancestor));
      ancestor = parent;
    }
  }

  const realRoot = await fs.realpath(root);
  const candidate = path.resolve(realAncestor, ...tail);
  const rel = path.relative(realRoot, candidate);
  if (rel.startsWith("..") || path.isAbsolute(rel)) {
    throw new Error(`Path escapes the workspace via symlink: ${requested}`);
  }
  return candidate;
}

/** Synchronous variant for callers that only need lexical containment. */
export function resolveInsideSync(workspace: string, requested: string): string {
  const root = path.resolve(workspace);
  const target = path.resolve(root, requested);
  const relative = path.relative(root, target);
  if (relative.startsWith("..") || path.isAbsolute(relative)) {
    throw new Error(`Path escapes the workspace: ${requested}`);
  }
  return target;
}

const DEFAULT_IGNORED = new Set([
  ".git", "node_modules", "dist", "build", "out", "target", "coverage",
  ".deepforge", ".idea", ".vscode", "__pycache__", ".next", ".nuxt"
]);

export function isIgnoredName(name: string, extra: ReadonlySet<string> = DEFAULT_IGNORED): boolean {
  return extra.has(name) || name.endsWith(".min.js") || name.endsWith(".map");
}

/** Files that must never be read into model context (secrets). */
const SENSITIVE_PATTERNS: RegExp[] = [
  /(^|[/\\])\.env($|\.|\b)/i,
  /\.(pem|key|p12|pfx|jks|keystore)$/i,
  /(^|[/\\])(id_rsa|id_ed25519|id_ecdsa|credentials?|secrets?)(\.|$)/i,
  /(^|[/\\])\.netrc$/i,
  /(^|[/\\])\.npmrc$/i,
  /(^|[/\\])\.pypirc$/i
];

export function isSensitivePath(requested: string): boolean {
  const normalized = requested.replace(/\\/g, "/");
  return SENSITIVE_PATTERNS.some(p => p.test(normalized));
}

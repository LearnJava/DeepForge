import type { PermissionCategory, PermissionPolicy, Tool } from "../types.js";

export interface PermissionConfig {
  /** Per-category policy. Default: read=allow, everything else=ask. */
  policies: Record<PermissionCategory, PermissionPolicy>;
  /** Per-tool overrides, keyed by tool name. */
  toolPolicies: Record<string, PermissionPolicy>;
}

export const DEFAULT_POLICIES: Record<PermissionCategory, PermissionPolicy> = {
  read: "allow",
  write: "ask",
  execute: "ask",
  destructive: "ask",
  network: "ask"
};

export type PermissionDecision = "allow" | "deny" | "ask";

/**
 * Central permission gate. Tools never decide approval themselves; the runtime
 * asks this gate before executing any tool whose policy is not "allow".
 * "session" behaves like "ask" but remembers the grant for the session.
 */
export class PermissionGate {
  private readonly sessionGrants = new Set<string>();

  constructor(readonly config: PermissionConfig) {}

  private policyFor(name: string, category: PermissionCategory): PermissionPolicy {
    return this.config.toolPolicies[name]
      ?? this.config.policies[category]
      ?? "ask";
  }

  /** Returns "allow" | "deny" | "ask" for a tool invocation. */
  decide(tool: Tool, args: unknown): PermissionDecision {
    const name = tool.definition.function.name;
    const category = tool.categoryFor?.(args) ?? tool.category;
    const policy = this.policyFor(name, category);
    if (policy === "deny") return "deny";
    if (policy === "allow") return "allow";
    if (policy === "session" && this.sessionGrants.has(name)) return "allow";
    return "ask";
  }

  /** Record a session-scoped grant (used when user picks "allow for session"). */
  grantSession(toolName: string): void {
    this.sessionGrants.add(toolName);
  }
}

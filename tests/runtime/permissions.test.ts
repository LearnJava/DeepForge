import { test } from "node:test";
import assert from "node:assert/strict";
import { PermissionGate } from "../../src/runtime/permissions.js";
import { fakeTool } from "../helpers.js";
import type { PermissionCategory, PermissionPolicy } from "../../src/types.js";

function gate(policies: Partial<Record<PermissionCategory, PermissionPolicy>> = {}, toolPolicies: Record<string, PermissionPolicy> = {}) {
  return new PermissionGate({
    policies: { read: "allow", write: "ask", execute: "ask", destructive: "ask", network: "ask", ...policies },
    toolPolicies
  });
}

test("read tools allowed by default policy", () => {
  const g = gate();
  assert.equal(g.decide(fakeTool("r", "x", "read"), {}), "allow");
});

test("write tools ask by default", () => {
  const g = gate();
  assert.equal(g.decide(fakeTool("w", "x", "write"), {}), "ask");
});

test("deny policy blocks", () => {
  const g = gate({ execute: "deny" });
  assert.equal(g.decide(fakeTool("c", "x", "execute"), {}), "deny");
});

test("allow policy bypasses ask", () => {
  const g = gate({ write: "allow" });
  assert.equal(g.decide(fakeTool("w", "x", "write"), {}), "allow");
});

test("session grant remembers approval for the session", () => {
  const g = gate({ write: "session" });
  const tool = fakeTool("w", "x", "write");
  assert.equal(g.decide(tool, {}), "ask");
  g.grantSession("w");
  assert.equal(g.decide(tool, {}), "allow");
});

test("per-tool override beats category policy", () => {
  const g = gate({}, { dangerous_write: "deny" });
  assert.equal(g.decide(fakeTool("dangerous_write", "x", "write"), {}), "deny");
});

test("categoryFor escalation changes the decision", () => {
  const g = gate({ destructive: "deny", execute: "allow" });
  const tool = {
    ...fakeTool("run", "x", "execute"),
    categoryFor: () => "destructive" as const
  };
  assert.equal(g.decide(tool, {}), "deny");
});

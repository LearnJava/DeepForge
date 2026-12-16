import type { Evidence, TaskState } from "../task/types.js";
import type { DiffAnalysis } from "./diff-inspector.js";

export type CompletionVerdictStatus = "completed" | "not_completed";

export interface CompletionVerifierInput {
  state: TaskState;
  evidence: Evidence[];
  /** Result of inspectDiff() when the workspace is a git repository. */
  diff?: DiffAnalysis;
}

export interface CompletionVerdict {
  verdict: CompletionVerdictStatus;
  reasons: string[];
  /** Set when a pre-existing failure was accepted via baseline evidence. */
  preExistingEvidenceId?: string;
  /** Set when the test requirement was satisfied by an explicit recorded exemption. */
  testsNotRequiredReason?: string;
}

const TESTS_NOT_REQUIRED = /\b(tests?|тесты)\s+(are\s+)?not\s+required\b|тесты\s+не\s+требуются/i;
const PRE_EXISTING = /pre[-_ ]?existing/i;

/**
 * An explicit "tests not required" record is a TaskState decision whose text
 * carries the marker and whose reason is non-empty.
 */
export function explicitTestsNotRequiredReason(state: TaskState): string | undefined {
  for (const decision of state.decisions) {
    if (TESTS_NOT_REQUIRED.test(decision.text) && decision.reason.trim().length > 0) {
      return decision.reason.trim();
    }
  }
  return undefined;
}

function isBaselineFailureEvidence(evidence: Evidence, command: string): boolean {
  if (evidence.type !== "test") return false;
  if (evidence.ref !== `baseline:${command}`) return false;
  if (!/^baseline\b/i.test(evidence.summary)) return false;
  if (/\bbaseline\s+pass\b/i.test(evidence.summary)) return false;
  return /(fail|error|timeout)/i.test(evidence.summary);
}

function preExistingBaselineEvidence(
  state: TaskState,
  evidence: Evidence[],
  command: string
): { evidenceId?: string; invalidClaim: boolean } {
  const byId = new Map(evidence.map(e => [e.id, e]));
  let invalidClaim = false;
  for (const decision of state.decisions) {
    if (!PRE_EXISTING.test(decision.text) && !PRE_EXISTING.test(decision.reason)) continue;
    const ids = new Set<string>();
    for (const text of [decision.text, decision.reason]) {
      for (const match of text.matchAll(/ev_[A-Za-z0-9]+/g)) ids.add(match[0]);
    }
    for (const id of ids) {
      const ev = byId.get(id);
      if (ev && isBaselineFailureEvidence(ev, command)) return { evidenceId: id, invalidClaim: false };
    }
    invalidClaim = true;
  }
  return { invalidClaim };
}

function blockedStepExplained(state: TaskState, stepId: string, description: string): boolean {
  const mentions = (text: string): boolean =>
    text.includes(stepId) || (description.length > 0 && text.includes(description));
  for (const question of state.openQuestions) {
    if (question.trim() && mentions(question)) return true;
  }
  for (const failure of state.failedAttempts) {
    if ([failure.action, failure.approach, failure.reason, failure.lesson].some(t => t.trim() && mentions(t))) {
      return true;
    }
  }
  for (const decision of state.decisions) {
    if ([decision.text, decision.reason].some(t => t.trim() && mentions(t))) return true;
  }
  return false;
}

/**
 * Completion gate (Stage 4.5). A text-only answer is provisional until:
 * criteria are proven with resolvable evidence, the last relevant test run
 * passed (or tests are explicitly waived with a reason, or a pre-existing
 * failure is backed by baseline evidence), the diff has no out-of-scope
 * changes, and no plan step is blocked without an explanation.
 */
export function verifyCompletion(input: CompletionVerifierInput): CompletionVerdict {
  const { state, evidence, diff } = input;
  const reasons: string[] = [];
  const byId = new Map(evidence.map(e => [e.id, e]));
  let preExistingEvidenceId: string | undefined;

  // 1. Acceptance criteria proven with valid, resolvable evidenceIds.
  for (const criterion of state.acceptanceCriteria) {
    if (criterion.status !== "proven") {
      reasons.push(`criterion ${criterion.id} is not proven (status: ${criterion.status})`);
      continue;
    }
    if (criterion.evidenceIds.length === 0) {
      reasons.push(`criterion ${criterion.id} is proven without evidenceIds`);
      continue;
    }
    for (const id of criterion.evidenceIds) {
      if (!id.trim() || !byId.has(id)) {
        reasons.push(`criterion ${criterion.id} references dangling evidenceId "${id}"`);
      }
    }
  }

  // 2 + 5. Last relevant test run passes, or tests are explicitly waived, or
  // the failure is a recorded pre-existing exception with baseline evidence.
  let testsNotRequiredReason: string | undefined;
  const latestTest = state.testResults.at(-1);
  if (latestTest) {
    if (latestTest.result === "pass") {
      const ev = byId.get(latestTest.evidenceId);
      if (!ev || ev.type !== "test") {
        reasons.push(`last test run "${latestTest.command}" references dangling test evidenceId "${latestTest.evidenceId}"`);
      }
    } else {
      const { evidenceId, invalidClaim } = preExistingBaselineEvidence(state, evidence, latestTest.command);
      if (evidenceId) {
        preExistingEvidenceId = evidenceId;
      } else {
        if (invalidClaim) {
          reasons.push(`pre-existing exception for "${latestTest.command}" lacks valid baseline failure evidence`);
        }
        reasons.push(`last relevant test run "${latestTest.command}" did not pass (${latestTest.result})`);
      }
    }
  } else {
    const waiver = explicitTestsNotRequiredReason(state);
    if (waiver) {
      testsNotRequiredReason = waiver;
    } else {
      const hasWork =
        state.acceptanceCriteria.length > 0 ||
        state.plan.length > 0 ||
        state.changedFiles.length > 0 ||
        (diff?.changedFiles.length ?? 0) > 0;
      if (hasWork) reasons.push("no relevant test run: run tests or record a justified \"tests not required\" decision");
    }
  }

  // 3. No unexplained / out-of-scope changes in the diff.
  if (diff && diff.outOfScope.length > 0) {
    reasons.push(`out-of-scope diff changes: ${diff.outOfScope.join(", ")}`);
  }

  // 4. No blocked plan step without an explanation.
  for (const step of state.plan) {
    if (step.status === "blocked" && step.evidenceIds.length === 0 && !blockedStepExplained(state, step.id, step.description)) {
      reasons.push(`blocked plan step ${step.id} has no explanation`);
    }
  }

  return {
    verdict: reasons.length === 0 ? "completed" : "not_completed",
    reasons,
    ...(preExistingEvidenceId ? { preExistingEvidenceId } : {}),
    ...(testsNotRequiredReason ? { testsNotRequiredReason } : {})
  };
}

/** User-role feedback injected back into the conversation after a failed check. */
export function formatCompletionFeedback(verdict: CompletionVerdict): string {
  const lines = [
    "Completion check failed. The task is not yet verified as complete.",
    "Resolve these issues before declaring done:",
    ...verdict.reasons.map(reason => `- ${reason}`)
  ];
  return lines.join("\n");
}

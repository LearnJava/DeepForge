import { test as it } from "node:test";
import assert from "node:assert/strict";
import { createEvidence } from "../src/task/store.js";
import { emptyTaskState, type Evidence, type TaskState } from "../src/task/types.js";
import { TaskStateUpdater } from "../src/task/updater.js";
import { TaskStore } from "../src/task/store.js";
import {
  explicitTestsNotRequiredReason,
  formatCompletionFeedback,
  verifyCompletion
} from "../src/quality/completion-verifier.js";
import type { DiffAnalysis } from "../src/quality/diff-inspector.js";
import { SessionStore } from "../src/storage/session-store.js";
import { readTrace } from "../src/observability/trace.js";
import { loadConfig } from "../src/config.js";
import {
  makeAgent,
  ScriptedProvider,
  tempWorkspace,
  textResult
} from "./helpers.js";

function fileEvidence(): Evidence {
  return createEvidence({ type: "file", ref: "src/a.ts", summary: "inspected", at: 100 });
}

function passEvidence(command = "npm test"): Evidence {
  return createEvidence({ type: "test", ref: command, summary: "pass (10ms)", at: 200 });
}

function baseState(fileEv: Evidence, testEv: Evidence): TaskState {
  const state = emptyTaskState("do work");
  state.acceptanceCriteria = [{
    id: "c1",
    statement: "feature works",
    status: "proven",
    evidenceIds: [fileEv.id]
  }];
  state.testResults = [{
    command: "npm test",
    result: "pass",
    summary: "pass (10ms)",
    at: 200,
    evidenceId: testEv.id
  }];
  return state;
}

it("blocks done without tests", () => {
  const fileEv = fileEvidence();
  const state = emptyTaskState("do work");
  state.acceptanceCriteria = [{
    id: "c1",
    statement: "feature works",
    status: "proven",
    evidenceIds: [fileEv.id]
  }];
  const verdict = verifyCompletion({ state, evidence: [fileEv] });
  assert.equal(verdict.verdict, "not_completed");
  assert.ok(verdict.reasons.some(r => /no relevant test run/i.test(r)));
});

it("allows with evidence", () => {
  const fileEv = fileEvidence();
  const testEv = passEvidence();
  const verdict = verifyCompletion({
    state: baseState(fileEv, testEv),
    evidence: [fileEv, testEv],
    diff: { changedFiles: [], outOfScope: [], suspicious: [], summary: "0 files changed" }
  });
  assert.equal(verdict.verdict, "completed");
  assert.deepEqual(verdict.reasons, []);
});

it("allows explicit tests-not-required with a reason", () => {
  const fileEv = fileEvidence();
  const state = emptyTaskState("docs only");
  state.acceptanceCriteria = [{
    id: "c1",
    statement: "docs updated",
    status: "proven",
    evidenceIds: [fileEv.id]
  }];
  state.decisions.push({ text: "tests not required", reason: "documentation-only change", at: 300 });
  assert.equal(explicitTestsNotRequiredReason(state), "documentation-only change");
  const verdict = verifyCompletion({ state, evidence: [fileEv] });
  assert.equal(verdict.verdict, "completed");
  assert.equal(verdict.testsNotRequiredReason, "documentation-only change");

  const blankReason = emptyTaskState();
  blankReason.decisions.push({ text: "tests not required", reason: "   ", at: 300 });
  assert.equal(explicitTestsNotRequiredReason(blankReason), undefined);
});

it("blocks dangling evidenceId", () => {
  const fileEv = fileEvidence();
  const testEv = passEvidence();
  const state = baseState(fileEv, testEv);
  state.acceptanceCriteria[0]!.evidenceIds = ["ev_missing"];
  const verdict = verifyCompletion({ state, evidence: [fileEv, testEv] });
  assert.equal(verdict.verdict, "not_completed");
  assert.ok(verdict.reasons.some(r => /dangling evidenceId "ev_missing"/.test(r)));
});

it("blocks out-of-scope diff", () => {
  const fileEv = fileEvidence();
  const testEv = passEvidence();
  const diff: DiffAnalysis = {
    changedFiles: [{
      path: "rogue.ts", insertions: 1, deletions: 0, hunks: [], inScope: false
    }],
    outOfScope: ["rogue.ts"],
    suspicious: [],
    summary: "1 file changed, 1 insertion(+), 0 deletions(-)"
  };
  const verdict = verifyCompletion({ state: baseState(fileEv, testEv), evidence: [fileEv, testEv], diff });
  assert.equal(verdict.verdict, "not_completed");
  assert.ok(verdict.reasons.some(r => /out-of-scope diff changes: rogue\.ts/.test(r)));
});

it("feedback is user message not tool result", async () => {
  const ws = await tempWorkspace();
  const sessionId = "completion-feedback";
  const updater = await TaskStateUpdater.load(new TaskStore(ws), sessionId);
  const fileEv = await updater.addEvidence({ type: "file", ref: "src/a.ts", summary: "inspected", at: 100 });
  await updater.addCriterion({
    id: "c1",
    statement: "feature works",
    status: "proven",
    evidenceIds: [fileEv.id]
  });

  const provider = new ScriptedProvider([
    textResult("done"),
    textResult("still done")
  ]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    traceEnabled: true,
    quality: { enabled: true, maxVerificationRetries: 1 }
  });
  const result = await agent.run("do work", sessionId);

  assert.equal(result.status, "not_completed");
  const secondMessages = provider.requests[1]!.messages;
  const last = secondMessages[secondMessages.length - 1]!;
  assert.equal(last.role, "user");
  assert.match(last.content ?? "", /Completion check failed/);
  assert.ok(!secondMessages.some(m => m.role === "tool" && /Completion check failed/.test(m.content ?? "")));

  const feedback = formatCompletionFeedback({ verdict: "not_completed", reasons: ["no tests"] });
  assert.match(feedback, /no tests/);

  const { events } = await readTrace(new SessionStore(ws).sessionPath(sessionId, "trace.jsonl"));
  const checks = events.filter(e => e.type === "completion.checked");
  assert.equal(checks.length, 2);
  assert.equal(checks[0]!.payload.verdict, "not_completed");
});

it("caps verification retries", async () => {
  const ws = await tempWorkspace();
  const sessionId = "completion-retries";
  const updater = await TaskStateUpdater.load(new TaskStore(ws), sessionId);
  const fileEv = await updater.addEvidence({ type: "file", ref: "src/a.ts", summary: "inspected", at: 100 });
  await updater.addCriterion({
    id: "c1",
    statement: "feature works",
    status: "proven",
    evidenceIds: [fileEv.id]
  });

  const provider = new ScriptedProvider([textResult("done")]);
  const { agent } = makeAgent({
    provider,
    workspace: ws,
    traceEnabled: true,
    quality: { enabled: true, maxVerificationRetries: 2 }
  });
  const result = await agent.run("do work", sessionId);
  assert.equal(result.status, "not_completed");
  assert.equal(provider.requests.length, 3, "initial answer + 2 retries");
  const feedbackMessages = provider.requests[2]!.messages.filter(
    m => m.role === "user" && /Completion check failed/.test(m.content ?? "")
  );
  assert.equal(feedbackMessages.length, 2);
});

it("pre-existing only with baseline evidence", () => {
  const fileEv = fileEvidence();
  const testEv = createEvidence({ type: "test", ref: "npm test", summary: "fail exit=1", at: 200 });
  const baselineFail = createEvidence({
    type: "test",
    ref: "baseline:npm test",
    summary: "baseline fail exit=1 (10ms)",
    at: 150
  });
  const baselinePass = createEvidence({
    type: "test",
    ref: "baseline:npm test",
    summary: "baseline pass (10ms)",
    at: 160
  });
  const state = baseState(fileEv, testEv);
  state.testResults = [{
    command: "npm test",
    result: "fail",
    summary: "fail exit=1",
    at: 200,
    evidenceId: testEv.id
  }];

  const withoutException = verifyCompletion({ state, evidence: [fileEv, testEv] });
  assert.equal(withoutException.verdict, "not_completed");

  const noBaseline = structuredClone(state);
  noBaseline.decisions.push({ text: "pre_existing failure", reason: "known issue", at: 250 });
  assert.equal(
    verifyCompletion({ state: noBaseline, evidence: [fileEv, testEv] }).verdict,
    "not_completed"
  );

  const passedBaseline = structuredClone(state);
  passedBaseline.decisions.push({
    text: "pre_existing failure",
    reason: `baseline passed ${baselinePass.id}`,
    at: 250
  });
  assert.equal(
    verifyCompletion({ state: passedBaseline, evidence: [fileEv, testEv, baselinePass] }).verdict,
    "not_completed"
  );

  const danglingBaseline = structuredClone(state);
  danglingBaseline.decisions.push({
    text: "pre_existing failure",
    reason: "baseline evidence ev_doesnotexist",
    at: 250
  });
  assert.equal(
    verifyCompletion({ state: danglingBaseline, evidence: [fileEv, testEv] }).verdict,
    "not_completed"
  );

  const valid = structuredClone(state);
  valid.decisions.push({
    text: "pre_existing failure",
    reason: `baseline failure ${baselineFail.id}`,
    at: 250
  });
  const verdict = verifyCompletion({ state: valid, evidence: [fileEv, testEv, baselineFail] });
  assert.equal(verdict.verdict, "completed");
  assert.equal(verdict.preExistingEvidenceId, baselineFail.id);
});

it("blocks unexplained blocked plan steps", () => {
  const fileEv = fileEvidence();
  const testEv = passEvidence();
  const state = baseState(fileEv, testEv);
  state.plan = [{ id: "p1", description: "migrate config", status: "blocked", evidenceIds: [] }];
  assert.equal(verifyCompletion({ state, evidence: [fileEv, testEv] }).verdict, "not_completed");
  state.openQuestions.push("p1: needs owner decision on config format");
  assert.equal(verifyCompletion({ state, evidence: [fileEv, testEv] }).verdict, "completed");
});

it("reads quality config defaults and env", () => {
  const ws = process.cwd();
  const prevEnabled = process.env.DEEPFORGE_QUALITY_ENABLED;
  const prevRetries = process.env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES;
  try {
    delete process.env.DEEPFORGE_QUALITY_ENABLED;
    delete process.env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES;
    const defaults = loadConfig(ws);
    assert.equal(defaults.quality.enabled, true);
    assert.equal(defaults.quality.maxVerificationRetries, 3);
    process.env.DEEPFORGE_QUALITY_ENABLED = "false";
    process.env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES = "5";
    const overridden = loadConfig(ws);
    assert.equal(overridden.quality.enabled, false);
    assert.equal(overridden.quality.maxVerificationRetries, 5);
  } finally {
    if (prevEnabled === undefined) delete process.env.DEEPFORGE_QUALITY_ENABLED;
    else process.env.DEEPFORGE_QUALITY_ENABLED = prevEnabled;
    if (prevRetries === undefined) delete process.env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES;
    else process.env.DEEPFORGE_QUALITY_MAX_VERIFICATION_RETRIES = prevRetries;
  }
});

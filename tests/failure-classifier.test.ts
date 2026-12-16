import { test as it } from "node:test";
import assert from "node:assert/strict";
import { classifyFailure, FAILURE_CLASSES } from "../src/quality/failure-classifier.js";

it("classifies test_failure", () => {
  const result = classifyFailure({
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "FAILED tests/test_math.py::test_add - AssertionError: assert 1 == 2"
  });
  assert.equal(result?.class, "test_failure");
});

it("classifies compile_error", () => {
  const result = classifyFailure({
    command: "cargo test",
    exitCode: 101,
    passed: false,
    stderr: "error[E0425]: cannot find value `x` in this scope"
  });
  assert.equal(result?.class, "compile_error");
});

it("classifies infra_failure", () => {
  const result = classifyFailure({
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "Error: Cannot find module 'left-pad'"
  });
  assert.equal(result?.class, "infra_failure");
});

it("classifies timeout", () => {
  const result = classifyFailure({
    command: "npm test",
    exitCode: null,
    passed: false,
    timedOut: true,
    error: "timed out after 120000ms"
  });
  assert.equal(result?.class, "timeout");
});

it("classifies flaky on pass after one bounded retry", () => {
  const first = {
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "FAILED test_x - AssertionError"
  };
  const retry = { command: "npm test", exitCode: 0, passed: true };
  const result = classifyFailure(retry, { previousAttempt: first });
  assert.equal(result?.class, "flaky");
  assert.equal(result?.retried, true);
  assert.equal(classifyFailure(retry), null);
});

it("classifies pre_existing with baseline evidence", () => {
  const current = {
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "FAILED test_x - AssertionError"
  };
  const baseline = {
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "FAILED test_x - AssertionError",
    baseline: true,
    evidenceId: "ev_baseline123"
  };
  const result = classifyFailure(current, { baseline });
  assert.equal(result?.class, "pre_existing");
  assert.equal(result?.baselineEvidenceId, "ev_baseline123");
  assert.match(result?.reason ?? "", /ev_baseline123/);
});

it("pre-existing requires baseline evidence", () => {
  const current = {
    command: "npm test",
    exitCode: 1,
    passed: false,
    stderr: "FAILED test_x - AssertionError"
  };

  // No baseline run at all -> ordinary failure.
  assert.equal(classifyFailure(current)?.class, "test_failure");

  // Baseline failed but has no evidence id -> never silently pre_existing.
  const withoutEvidence = classifyFailure(current, {
    baseline: { ...current, baseline: true }
  });
  assert.equal(withoutEvidence?.class, "test_failure");
  assert.equal(withoutEvidence?.baselineEvidenceId, undefined);

  // Baseline passed -> current failure is new.
  assert.equal(
    classifyFailure(current, {
      baseline: { ...current, passed: true, exitCode: 0, stderr: "", baseline: true, evidenceId: "ev_ok" }
    })?.class,
    "test_failure"
  );

  // Evidence not marked as a baseline run is not accepted.
  assert.equal(
    classifyFailure(current, {
      baseline: { ...current, baseline: false, evidenceId: "ev_not_baseline" }
    })?.class,
    "test_failure"
  );

  // Baseline evidence for a different failure class does not excuse the new failure.
  assert.equal(
    classifyFailure(current, {
      baseline: {
        command: "npm test",
        exitCode: 1,
        passed: false,
        stderr: "Error: Cannot find module 'x'",
        baseline: true,
        evidenceId: "ev_infra"
      }
    })?.class,
    "test_failure"
  );

  // Different command's baseline evidence is rejected.
  assert.equal(
    classifyFailure(current, {
      baseline: { ...current, command: "pytest", baseline: true, evidenceId: "ev_other_cmd" }
    })?.class,
    "test_failure"
  );
});

it("taxonomy is fixed", () => {
  assert.deepEqual([...FAILURE_CLASSES], [
    "test_failure",
    "compile_error",
    "infra_failure",
    "timeout",
    "flaky",
    "pre_existing"
  ]);
});

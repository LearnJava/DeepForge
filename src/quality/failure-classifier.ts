export const FAILURE_CLASSES = [
  "test_failure",
  "compile_error",
  "infra_failure",
  "timeout",
  "flaky",
  "pre_existing"
] as const;

export type FailureClass = (typeof FAILURE_CLASSES)[number];

/** Structural subset of TestRunResult; baseline evidence must carry `baseline: true` + `evidenceId`. */
export interface ClassificationInput {
  command?: string;
  exitCode?: number | null;
  stdout?: string;
  stderr?: string;
  timedOut?: boolean;
  passed?: boolean;
  denied?: boolean;
  error?: string;
  evidenceId?: string;
  baseline?: boolean;
}

export interface FailureClassifierOptions {
  /** Immediately preceding failed attempt of the same command (one bounded retry). */
  previousAttempt?: ClassificationInput;
  /** Baseline run at pre-change HEAD; only this evidence can justify `pre_existing`. */
  baseline?: ClassificationInput;
}

export interface FailureClassification {
  class: FailureClass;
  reason: string;
  /** Set only for `pre_existing`: the baseline evidence that proves the failure already existed. */
  baselineEvidenceId?: string;
  /** Set only for `flaky`: the single retry passed after a failed attempt. */
  retried?: boolean;
}

const COMPILE_PATTERNS = [
  /error\[/i,
  /\berror TS\d+/i,
  /\bcould not compile\b/i,
  /\bcompilation failed\b/i
];

const INFRA_PATTERNS = [
  /cannot find module/i,
  /err_module_not_found/i,
  /module not found/i,
  /no module named/i,
  /importerror/i,
  /import error/i,
  /failed to build/i,
  /build failed/i,
  /could not build/i,
  /command not found/i,
  /is not recognized as an internal or external command/i,
  /\bENOENT\b/,
  /\bEACCES\b/,
  /\bpermission denied\b/i,
  /\bsegmentation fault\b/i
];

const TEST_FAILURE_PATTERNS = [
  /\bFAILED\b/,
  /\bAssertionError\b/,
  /\bassert\b/i,
  /\bnot ok\b/i,
  /\bFail(?:ed|ure)?\b/
];

function isPassed(input: ClassificationInput): boolean {
  if (input.passed !== undefined) return input.passed;
  if (input.timedOut || input.denied) return false;
  if (typeof input.exitCode === "number") return input.exitCode === 0;
  return false;
}

function outputOf(input: ClassificationInput): string {
  const parts = [input.stderr, input.stdout, input.error].filter((v): v is string => typeof v === "string" && v.length > 0);
  return parts.join("\n");
}

function classifyFailed(input: ClassificationInput): { class: FailureClass; reason: string } {
  if (input.timedOut === true || /\btimed?\s*out\b/i.test(input.error ?? "")) {
    return { class: "timeout", reason: input.error ?? "runner reported timeout" };
  }
  if (input.denied) {
    return { class: "infra_failure", reason: input.error ?? "command denied by permission gate" };
  }

  const output = outputOf(input);
  if (COMPILE_PATTERNS.some(re => re.test(output))) {
    return { class: "compile_error", reason: "compiler error marker in output" };
  }
  if (input.exitCode === null || INFRA_PATTERNS.some(re => re.test(output))) {
    return { class: "infra_failure", reason: input.exitCode === null ? "no exit code (spawn/abort failure)" : "import/build/infra error marker in output" };
  }
  if (TEST_FAILURE_PATTERNS.some(re => re.test(output))) {
    return { class: "test_failure", reason: "test failure/assertion marker in output" };
  }
  return {
    class: "test_failure",
    reason: typeof input.exitCode === "number" ? `non-zero exit code ${input.exitCode}` : "run failed"
  };
}

function isBaselineFailure(input: ClassificationInput): boolean {
  if (input.baseline === true) return !isPassed(input);
  return false;
}

/**
 * Classifies a test run result into the fixed Stage 4 taxonomy.
 * Returns `null` for a clean pass with no failed retry attempt.
 */
export function classifyFailure(
  result: ClassificationInput,
  options: FailureClassifierOptions = {}
): FailureClassification | null {
  if (isPassed(result)) {
    const prev = options.previousAttempt;
    if (prev && !isPassed(prev)) {
      return { class: "flaky", reason: "failed first attempt, passed on one bounded retry", retried: true };
    }
    return null;
  }

  const current = classifyFailed(result);
  const baseline = options.baseline;
  const sameCommand = !baseline?.command || !result.command || baseline.command === result.command;
  if (
    baseline &&
    sameCommand &&
    isBaselineFailure(baseline) &&
    typeof baseline.evidenceId === "string" &&
    baseline.evidenceId.length > 0 &&
    classifyFailed(baseline).class === current.class
  ) {
    return {
      class: "pre_existing",
      reason: `${current.class} already present in baseline (${baseline.evidenceId})`,
      baselineEvidenceId: baseline.evidenceId
    };
  }

  return current;
}

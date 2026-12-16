export interface AcceptanceCriterion {
  id: string;
  statement: string;
  status: "open" | "proven" | "disproven";
  evidenceIds: string[];
}

export interface PlanStep {
  id: string;
  description: string;
  status: "pending" | "in_progress" | "completed" | "blocked";
  evidenceIds: string[];
}

export interface TaskState {
  schemaVersion: 1;
  goal: string;
  acceptanceCriteria: AcceptanceCriterion[];
  constraints: string[];
  plan: PlanStep[];
  decisions: { text: string; reason: string; at: number }[];
  verifiedFacts: { claim: string; evidenceId: string; at: number }[];
  openHypotheses: {
    claim: string;
    test: string;
    status: "open" | "rejected" | "confirmed";
    rejectionReason?: string;
  }[];
  inspectedFiles: {
    path: string;
    reason: string;
    finding: string;
    relevance: "primary" | "supporting" | "ruled-out";
    hash: string;
    lastReadAt: number;
  }[];
  changedFiles: { path: string; reason: string }[];
  testResults: {
    command: string;
    result: "pass" | "fail" | "error";
    summary: string;
    at: number;
    evidenceId: string;
  }[];
  failedAttempts: { action: string; approach: string; reason: string; lesson: string; at: number }[];
  openQuestions: string[];
  nextAction: string;
  updatedAt: number;
}

export interface Evidence {
  id: string;
  type: "test" | "diff" | "file" | "tool" | "command";
  ref: string;
  summary: string;
  at: number;
}

export function emptyTaskState(goal = ""): TaskState {
  return {
    schemaVersion: 1,
    goal,
    acceptanceCriteria: [],
    constraints: [],
    plan: [],
    decisions: [],
    verifiedFacts: [],
    openHypotheses: [],
    inspectedFiles: [],
    changedFiles: [],
    testResults: [],
    failedAttempts: [],
    openQuestions: [],
    nextAction: "",
    updatedAt: Date.now()
  };
}

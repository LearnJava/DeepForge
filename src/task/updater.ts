import type { TraceEventType } from "../observability/events.js";
import { createEvidence, TaskStore, type LoadStatus } from "./store.js";
import { emptyTaskState, type AcceptanceCriterion, type Evidence, type PlanStep, type TaskState } from "./types.js";

export type TraceSink = (type: TraceEventType, payload: Record<string, unknown>) => void | Promise<void>;

type HypothesisStatus = TaskState["openHypotheses"][number]["status"];
type TestResultStatus = TaskState["testResults"][number]["result"];
type Relevance = TaskState["inspectedFiles"][number]["relevance"];

export interface InspectedFileUpdate {
  path: string;
  reason?: string;
  finding?: string;
  relevance?: Relevance;
  hash?: string;
  lastReadAt?: number;
}

/**
 * All semantic/mechanical mutations of TaskState. Every method persists both
 * files atomically and emits `taskstate.updated`; evidence is only ever added.
 * Evidence-referencing items are validated before they are stored.
 */
export class TaskStateUpdater {
  constructor(
    private readonly store: TaskStore,
    private readonly sessionId: string,
    private readonly state: TaskState,
    private readonly evidence: Evidence[],
    private readonly emit?: TraceSink
  ) {}

  static async load(store: TaskStore, sessionId: string, goal = "", emit?: TraceSink): Promise<TaskStateUpdater> {
    const task = await store.loadTaskState(sessionId);
    const ev = await store.loadEvidence(sessionId);
    const state = task.status === "ok" ? task.state : emptyTaskState(goal);
    if (task.status === "missing" && goal) state.goal = goal;
    return new TaskStateUpdater(store, sessionId, state, ev.status === "ok" ? ev.evidence : [], emit);
  }

  getState(): TaskState {
    return this.state;
  }

  getEvidence(): Evidence[] {
    return this.evidence;
  }

  private hasEvidence(id: string): boolean {
    return this.evidence.some(e => e.id === id);
  }

  private assertEvidenceIds(ids: string[], label: string): void {
    for (const id of ids) {
      if (!this.hasEvidence(id)) throw new Error(`${label} references unknown evidenceId "${id}".`);
    }
  }

  private async persist(operation: string, payload: Record<string, unknown> = {}): Promise<TaskState> {
    this.state.updatedAt = Date.now();
    await this.store.saveTaskState(this.sessionId, this.state);
    await this.emit?.("taskstate.updated", { operation, ...payload });
    return this.state;
  }

  async addEvidence(input: Omit<Evidence, "id"> | Evidence): Promise<Evidence> {
    const ev = "id" in input ? input : createEvidence(input);
    const existing = this.evidence.find(e => e.id === ev.id);
    if (existing) return existing;
    this.evidence.push(ev);
    await this.store.saveEvidence(this.sessionId, this.evidence);
    await this.emit?.("evidence.added", { id: ev.id, type: ev.type, ref: ev.ref });
    await this.emit?.("taskstate.updated", { operation: "add_evidence", evidenceId: ev.id });
    return ev;
  }

  async setGoal(goal: string): Promise<TaskState> {
    this.state.goal = goal;
    return this.persist("set_goal");
  }

  async addCriterion(criterion: Omit<AcceptanceCriterion, "evidenceIds"> & { evidenceIds?: string[] }): Promise<TaskState> {
    const evidenceIds = criterion.evidenceIds ?? [];
    this.assertEvidenceIds(evidenceIds, "Acceptance criterion");
    const existing = this.state.acceptanceCriteria.find(c => c.id === criterion.id);
    if (existing) {
      existing.statement = criterion.statement;
      existing.status = criterion.status;
      existing.evidenceIds = evidenceIds;
    } else {
      this.state.acceptanceCriteria.push({
        id: criterion.id,
        statement: criterion.statement,
        status: criterion.status,
        evidenceIds
      });
    }
    return this.persist("add_criterion", { criterionId: criterion.id });
  }

  async setCriteria(criteria: AcceptanceCriterion[]): Promise<TaskState> {
    for (const c of criteria) this.assertEvidenceIds(c.evidenceIds, `Acceptance criterion ${c.id}`);
    this.state.acceptanceCriteria = criteria.map(c => ({ ...c, evidenceIds: [...c.evidenceIds] }));
    return this.persist("set_criteria");
  }

  async addConstraint(constraint: string): Promise<TaskState> {
    if (!this.state.constraints.includes(constraint)) this.state.constraints.push(constraint);
    return this.persist("add_constraint");
  }

  async addDecision(text: string, reason: string): Promise<TaskState> {
    this.state.decisions.push({ text, reason, at: Date.now() });
    return this.persist("add_decision");
  }

  async addVerifiedFact(claim: string, evidenceId: string): Promise<TaskState> {
    if (!this.hasEvidence(evidenceId)) throw new Error(`Verified fact references unknown evidenceId "${evidenceId}".`);
    this.state.verifiedFacts.push({ claim, evidenceId, at: Date.now() });
    return this.persist("add_verified_fact", { evidenceId });
  }

  async markHypothesis(
    claim: string,
    status: HypothesisStatus,
    rejectionReason?: string,
    test?: string
  ): Promise<TaskState> {
    const existing = this.state.openHypotheses.find(h => h.claim === claim);
    if (existing) {
      existing.status = status;
      if (test !== undefined) existing.test = test;
      if (rejectionReason !== undefined) existing.rejectionReason = rejectionReason;
      else if (status !== "rejected") delete existing.rejectionReason;
    } else {
      this.state.openHypotheses.push({
        claim,
        test: test ?? "",
        status,
        ...(rejectionReason !== undefined ? { rejectionReason } : {})
      });
    }
    return this.persist("mark_hypothesis", { status });
  }

  async updateInspectedFile(input: InspectedFileUpdate): Promise<TaskState> {
    const existing = this.state.inspectedFiles.find(f => f.path === input.path);
    if (existing) {
      if (input.reason !== undefined) existing.reason = input.reason;
      if (input.finding !== undefined) existing.finding = input.finding;
      if (input.relevance !== undefined) existing.relevance = input.relevance;
      if (input.hash !== undefined) existing.hash = input.hash;
      if (input.lastReadAt !== undefined) existing.lastReadAt = input.lastReadAt;
    } else {
      this.state.inspectedFiles.push({
        path: input.path,
        reason: input.reason ?? "",
        finding: input.finding ?? "",
        relevance: input.relevance ?? "supporting",
        hash: input.hash ?? "",
        lastReadAt: input.lastReadAt ?? Date.now()
      });
    }
    return this.persist("update_inspected_file", { path: input.path });
  }

  async addChangedFile(filePath: string, reason: string): Promise<TaskState> {
    const existing = this.state.changedFiles.find(f => f.path === filePath);
    if (existing) existing.reason = reason;
    else this.state.changedFiles.push({ path: filePath, reason });
    return this.persist("add_changed_file", { path: filePath });
  }

  async addTestResult(
    command: string,
    result: TestResultStatus,
    summary: string,
    at = Date.now(),
    evidenceId?: string
  ): Promise<TaskState> {
    let id = evidenceId;
    if (id === undefined) {
      const ev = await this.addEvidence({ type: "test", ref: command, summary, at });
      id = ev.id;
    } else if (!this.hasEvidence(id)) {
      throw new Error(`Test result references unknown evidenceId "${id}".`);
    }
    this.state.testResults.push({ command, result, summary, at, evidenceId: id });
    return this.persist("add_test_result", { evidenceId: id, result });
  }

  async setNextAction(nextAction: string): Promise<TaskState> {
    this.state.nextAction = nextAction;
    return this.persist("set_next_action");
  }

  async updatePlan(plan: PlanStep[]): Promise<TaskState> {
    for (const step of plan) this.assertEvidenceIds(step.evidenceIds ?? [], `Plan step ${step.id}`);
    this.state.plan = plan.map(s => ({ ...s, evidenceIds: [...(s.evidenceIds ?? [])] }));
    await this.emit?.("plan.updated", {
      steps: this.state.plan.map(s => ({ id: s.id, status: s.status }))
    });
    return this.persist("update_plan");
  }

  async addFailedAttempt(action: string, approach: string, reason: string, lesson: string): Promise<TaskState> {
    this.state.failedAttempts.push({ action, approach, reason, lesson, at: Date.now() });
    return this.persist("add_failed_attempt");
  }

  async addOpenQuestion(question: string): Promise<TaskState> {
    if (!this.state.openQuestions.includes(question)) this.state.openQuestions.push(question);
    return this.persist("add_open_question");
  }
}

export type { LoadStatus };

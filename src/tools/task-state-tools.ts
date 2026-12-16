import { z } from "zod";
import type { Tool, ToolContext, ToolResult } from "../types.js";
import { TaskStore } from "../task/store.js";
import { TaskStateUpdater } from "../task/updater.js";

const criterionSchema = z.object({
  id: z.string().min(1),
  statement: z.string().min(1),
  status: z.enum(["open", "proven", "disproven"]).default("open"),
  evidenceIds: z.array(z.string().min(1)).default([])
}).strict();

const planStepSchema = z.object({
  id: z.string().min(1),
  description: z.string().min(1),
  status: z.enum(["pending", "in_progress", "completed", "blocked"]),
  evidenceIds: z.array(z.string().min(1)).default([])
}).strict();

const taskStateUpdateSchema = z.discriminatedUnion("operation", [
  z.object({ operation: z.literal("set_goal"), goal: z.string().min(1) }).strict(),
  z.object({
    operation: z.literal("add_criterion"),
    id: z.string().min(1),
    statement: z.string().min(1),
    status: z.enum(["open", "proven", "disproven"]).default("open"),
    evidenceIds: z.array(z.string().min(1)).default([])
  }).strict(),
  z.object({ operation: z.literal("set_criteria"), criteria: z.array(criterionSchema) }).strict(),
  z.object({ operation: z.literal("add_constraint"), constraint: z.string().min(1) }).strict(),
  z.object({ operation: z.literal("add_decision"), text: z.string().min(1), reason: z.string().min(1) }).strict(),
  z.object({
    operation: z.literal("add_verified_fact"),
    claim: z.string().min(1),
    evidenceId: z.string().min(1)
  }).strict(),
  z.object({
    operation: z.literal("mark_hypothesis"),
    claim: z.string().min(1),
    status: z.enum(["open", "rejected", "confirmed"]),
    test: z.string().optional(),
    rejectionReason: z.string().optional()
  }).strict(),
  z.object({ operation: z.literal("update_plan"), plan: z.array(planStepSchema) }).strict(),
  z.object({ operation: z.literal("set_next_action"), nextAction: z.string().min(1) }).strict(),
  z.object({
    operation: z.literal("add_failed_attempt"),
    action: z.string().min(1),
    approach: z.string().min(1),
    reason: z.string().min(1),
    lesson: z.string().min(1)
  }).strict(),
  z.object({ operation: z.literal("add_open_question"), question: z.string().min(1) }).strict()
]);

type TaskStateUpdate = z.infer<typeof taskStateUpdateSchema>;

const parameters = {
  type: "object",
  properties: {
    operation: {
      type: "string",
      enum: [
        "set_goal", "add_criterion", "set_criteria", "add_constraint", "add_decision",
        "add_verified_fact", "mark_hypothesis", "update_plan", "set_next_action",
        "add_failed_attempt", "add_open_question"
      ]
    },
    goal: { type: "string" },
    id: { type: "string" },
    statement: { type: "string" },
    status: { type: "string" },
    evidenceIds: { type: "array", items: { type: "string" } },
    criteria: {
      type: "array",
      items: { type: "object", properties: { id: { type: "string" }, statement: { type: "string" }, status: { type: "string" }, evidenceIds: { type: "array", items: { type: "string" } } }, required: ["id", "statement"], additionalProperties: false }
    },
    constraint: { type: "string" },
    text: { type: "string" },
    reason: { type: "string" },
    claim: { type: "string" },
    evidenceId: { type: "string" },
    test: { type: "string" },
    rejectionReason: { type: "string" },
    plan: {
      type: "array",
      items: { type: "object", properties: { id: { type: "string" }, description: { type: "string" }, status: { type: "string" }, evidenceIds: { type: "array", items: { type: "string" } } }, required: ["id", "description", "status"], additionalProperties: false }
    },
    nextAction: { type: "string" },
    action: { type: "string" },
    approach: { type: "string" },
    lesson: { type: "string" },
    question: { type: "string" }
  },
  required: ["operation"],
  additionalProperties: false
};

function fail(error: unknown): ToolResult {
  return { ok: false, output: "", error: error instanceof Error ? error.message : String(error) };
}

async function resolveUpdater(context: ToolContext): Promise<TaskStateUpdater> {
  if (context.taskStateUpdater) return context.taskStateUpdater;
  if (!context.sessionId) throw new Error("update_task_state requires a session context.");
  const store = new TaskStore(context.workspace);
  return TaskStateUpdater.load(store, context.sessionId);
}

async function applyUpdate(updater: TaskStateUpdater, update: TaskStateUpdate): Promise<void> {
  switch (update.operation) {
    case "set_goal":
      await updater.setGoal(update.goal);
      return;
    case "add_criterion":
      await updater.addCriterion({
        id: update.id,
        statement: update.statement,
        status: update.status,
        evidenceIds: update.evidenceIds
      });
      return;
    case "set_criteria":
      await updater.setCriteria(update.criteria);
      return;
    case "add_constraint":
      await updater.addConstraint(update.constraint);
      return;
    case "add_decision":
      await updater.addDecision(update.text, update.reason);
      return;
    case "add_verified_fact":
      await updater.addVerifiedFact(update.claim, update.evidenceId);
      return;
    case "mark_hypothesis":
      await updater.markHypothesis(update.claim, update.status, update.rejectionReason, update.test);
      return;
    case "update_plan":
      await updater.updatePlan(update.plan);
      return;
    case "set_next_action":
      await updater.setNextAction(update.nextAction);
      return;
    case "add_failed_attempt":
      await updater.addFailedAttempt(update.action, update.approach, update.reason, update.lesson);
      return;
    case "add_open_question":
      await updater.addOpenQuestion(update.question);
      return;
  }
}

export function createTaskStateTools(): Tool[] {
  const updateTaskState: Tool = {
    category: "read",
    definition: {
      type: "function",
      function: {
        name: "update_task_state",
        description:
          "Update semantic session task state: goal, acceptance criteria, constraints, plan, " +
          "decisions, verified facts (must reference an existing evidenceId), hypotheses, " +
          "next action, failed attempts, open questions. Read-only with respect to workspace files.",
        parameters
      }
    },
    summarize: args => `Update task state: ${(args as { operation?: string }).operation ?? "?"}`,
    async execute(args: unknown, context: ToolContext): Promise<ToolResult> {
      try {
        const parsed = taskStateUpdateSchema.safeParse(args);
        if (!parsed.success) {
          const detail = parsed.error.issues
            .map(issue => `${issue.path.join(".") || "update"}: ${issue.message}`)
            .join("; ");
          throw new Error(`Invalid task state update: ${detail}`);
        }
        const updater = await resolveUpdater(context);
        await applyUpdate(updater, parsed.data);
        return { ok: true, output: `Task state updated (${parsed.data.operation}).` };
      } catch (error) {
        return fail(error);
      }
    }
  };
  return [updateTaskState];
}

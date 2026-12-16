import fs from "node:fs/promises";
import path from "node:path";
import { z } from "zod";

/**
 * Benchmark task schema (plan 0.3). Tasks live in benchmarks/tasks/<difficulty>/*.json.
 * `repository` is either a repo-relative fixture path
 * ("benchmarks/fixtures/sample-ts-project", startingCommit "HEAD" sentinel)
 * or an external "host/owner/repo" with a pinned SHA.
 */

export const acceptanceCheckSchema = z.object({
  id: z.string().min(1),
  type: z.enum(["file-exists", "file-contains", "test-passes", "command-exits-zero", "diff-contains", "manual"]),
  description: z.string(),
  /** "proof" gates success; "guard" only feeds regression. Default "proof". */
  role: z.enum(["proof", "guard"]).default("proof"),
  params: z.record(z.unknown()).default({})
});

export const benchmarkTaskSchema = z.object({
  id: z.string().min(1),
  difficulty: z.enum(["small", "medium", "hard"]),
  description: z.string(),
  repository: z.string().min(1),
  startingCommit: z.string().min(1),
  prompt: z.string().min(1),
  acceptanceChecks: z.array(acceptanceCheckSchema).min(1),
  maxTokens: z.number().int().positive().optional(),
  maxRequests: z.number().int().positive().optional(),
  maxCostUsd: z.number().positive().optional(),
  timeoutMs: z.number().int().positive(),
  tags: z.array(z.string()).default([]),
  scenario: z.enum(["kill-resume", "false-completion-probe"]).optional()
});

export type AcceptanceCheck = z.infer<typeof acceptanceCheckSchema>;
export type BenchmarkTask = z.infer<typeof benchmarkTaskSchema>;

export function parseTask(raw: unknown, source = "<inline>"): BenchmarkTask {
  const result = benchmarkTaskSchema.safeParse(raw);
  if (!result.success) {
    throw new Error(`Invalid benchmark task in ${source}: ${result.error.issues.map(i => `${i.path.join(".")}: ${i.message}`).join("; ")}`);
  }
  return result.data;
}

export async function loadTaskFile(file: string): Promise<BenchmarkTask> {
  const raw = JSON.parse(await fs.readFile(file, "utf8")) as unknown;
  return parseTask(raw, file);
}

/** Loads every .json task file under tasksDir (recursive). */
export async function loadAllTasks(tasksDir: string): Promise<BenchmarkTask[]> {
  const tasks: BenchmarkTask[] = [];
  async function walk(dir: string): Promise<void> {
    for (const entry of await fs.readdir(dir, { withFileTypes: true })) {
      const full = path.join(dir, entry.name);
      if (entry.isDirectory()) await walk(full);
      else if (entry.name.endsWith(".json")) tasks.push(await loadTaskFile(full));
    }
  }
  await walk(tasksDir);
  tasks.sort((a, b) => a.id.localeCompare(b.id));
  return tasks;
}

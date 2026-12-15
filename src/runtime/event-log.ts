import fs from "node:fs";
import path from "node:path";

/**
 * Opt-in JSONL event protocol for process control (AgentForge).
 * Enabled via DEEPFORGE_EVENT_LOG=<path>. One JSON object per line:
 *   {"v":1,"ts":"...","session":"...","type":"...", ...data}
 * Event types: session_started, task_started, llm_request, llm_response,
 * tool_activity, approval_required, task_completed|task_failed|task_cancelled|
 * task_budget_exceeded|task_max_turns_reached, session_finished.
 */
export class EventLog {
  private readonly file: string;
  private readonly sessionId: string;

  constructor(file: string, sessionId: string) {
    this.file = file;
    this.sessionId = sessionId;
    fs.mkdirSync(path.dirname(path.resolve(file)), { recursive: true });
  }

  emit(type: string, data: Record<string, unknown> = {}): void {
    const line = JSON.stringify({ v: 1, ts: new Date().toISOString(), session: this.sessionId, type, ...data });
    try {
      fs.appendFileSync(this.file, line + "\n");
    } catch {
      // Event log must never break the agent run.
    }
  }
}

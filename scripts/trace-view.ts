#!/usr/bin/env tsx
import path from "node:path";
import { SessionStore } from "../src/storage/session-store.js";
import { formatTraceView, reconstructContextDecisions, readTrace } from "../src/observability/trace.js";

/**
 * Trace viewer: reads `.deepforge/sessions/<id>.trace.jsonl` (or an explicit
 * trace file) and reconstructs context decisions: what entered the context
 * and what was dropped.
 *
 *   tsx scripts/trace-view.ts <session-id | trace.jsonl> [--workspace <dir>] [--json]
 */
async function main(): Promise<void> {
  const argv = process.argv.slice(2);
  let target = "";
  let workspace = process.cwd();
  let json = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a === "--workspace") workspace = path.resolve(argv[++i] ?? workspace);
    else if (a === "--json") json = true;
    else if (a === "--help" || a === "-h") {
      console.log("Usage: trace-view <session-id | trace.jsonl> [--workspace dir] [--json]");
      return;
    } else if (!a.startsWith("--")) target = a;
  }
  if (!target) {
    console.error("Usage: trace-view <session-id | trace.jsonl> [--workspace dir] [--json]");
    process.exitCode = 2;
    return;
  }
  const file = target.endsWith(".jsonl")
    ? path.resolve(target)
    : new SessionStore(workspace).sessionPath(target, "trace.jsonl");
  const { events, corruptLines } = await readTrace(file);
  if (json) {
    console.log(JSON.stringify({ file, corruptLines, decisions: reconstructContextDecisions(events) }, null, 2));
    return;
  }
  console.log(`Trace: ${file}`);
  if (corruptLines) console.log(`Corrupt lines skipped: ${corruptLines}`);
  console.log(formatTraceView(events));
}

main().catch(error => {
  console.error(`trace-view error: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
});

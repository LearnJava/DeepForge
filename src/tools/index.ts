import type { Tool } from "../types.js";
import { createCommandTools } from "./command-tools.js";
import { createFsTools } from "./fs-tools.js";
import { createGitTools } from "./git-tools.js";
import { createWriteTools } from "./write-tools.js";
import { createTaskStateTools } from "./task-state-tools.js";

export function createDefaultTools(): Tool[] {
  return [
    ...createFsTools(),
    ...createGitTools(),
    ...createWriteTools(),
    ...createCommandTools(),
    ...createTaskStateTools()
  ];
}

/** Backwards-compatible alias used by early scaffolds. */
export { createDefaultTools as createWorkspaceTools };

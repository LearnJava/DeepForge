import fs from "node:fs/promises";
import type { PriceSchedule } from "./cost-ledger.js";

/**
 * Price schedules are data, not code. A schedule file is JSON:
 * {
 *   "schedules": [
 *     { "id": "deepseek-chat-2026-01", "models": ["deepseek-chat", "deepseek-flash"],
 *       "currency": "USD", "inputPerMillion": 0.27, "cachedInputPerMillion": 0.07,
 *       "outputPerMillion": 1.10, "effectiveFrom": "2026-01-01" }
 *   ]
 * }
 * Missing/invalid data yields "cost unavailable", never invented numbers.
 */
export interface PriceFile {
  schedules: Array<PriceSchedule & { models?: string[]; effectiveFrom?: string }>;
}

export async function loadPriceSchedules(filePath: string): Promise<PriceFile["schedules"]> {
  if (!filePath) return [];
  try {
    const raw = await fs.readFile(filePath, "utf8");
    const parsed = JSON.parse(raw) as PriceFile;
    return Array.isArray(parsed.schedules) ? parsed.schedules : [];
  } catch {
    return [];
  }
}

export function findSchedule(schedules: PriceFile["schedules"], model: string): PriceSchedule | undefined {
  // Last matching schedule wins so newer entries can override older ones.
  for (let i = schedules.length - 1; i >= 0; i--) {
    const s = schedules[i]!;
    if (!s.models || s.models.includes(model) || s.id === model) {
      return { id: s.id, currency: s.currency, inputPerMillion: s.inputPerMillion, cachedInputPerMillion: s.cachedInputPerMillion, outputPerMillion: s.outputPerMillion };
    }
  }
  return undefined;
}

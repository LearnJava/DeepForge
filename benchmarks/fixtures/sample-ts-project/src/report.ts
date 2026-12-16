import { average } from "./stats.js";
export function formatReport(values: number[]): string {
  const avg = average(values);
  return avg === null ? "Average: n/a" : `Average: ${avg}`;
}

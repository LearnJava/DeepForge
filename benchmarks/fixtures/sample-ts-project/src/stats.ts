import { roundTo } from "./round.js";
export function average(values: number[]): number | null {
  if (values.length === 0) return null;
  const sum = values.reduce((a, b) => a + b, 0);
  return roundTo(sum / values.length, 2);
}

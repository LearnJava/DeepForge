/** Round value to `digits` decimal places. */
export function roundTo(value: number, digits: number): number {
  return Math.round(value * digits) / digits;
}

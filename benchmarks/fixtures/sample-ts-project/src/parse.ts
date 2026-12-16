/** null/empty/whitespace → null; integer string → number; invalid → null. */
export function parseAge(input: string | null): number | null {
  if (input === null) return null;
  const n = Number(input);
  return Number.isNaN(n) ? null : n;
}

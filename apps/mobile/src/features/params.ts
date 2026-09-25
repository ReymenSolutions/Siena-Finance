/** Keeps only non-empty string search params (deep links never carry arrays here). */
export function cleanParams(p: Record<string, string | string[] | undefined>): Record<string, string> {
  const out: Record<string, string> = {};
  for (const [k, v] of Object.entries(p)) if (typeof v === 'string' && v) out[k] = v;
  return out;
}

/** Formatting helpers shared by the world (canvas textures) and the panels. */

export const DASH = "—";

/** Numbers render as-is; null renders as a dash. Never invent a number. */
export function fmtNum(n: number | null | undefined): string {
  if (n === null || n === undefined || Number.isNaN(n)) return DASH;
  return String(n);
}

/** Empty strings render as a dash. */
export function fmtText(s: string | null | undefined): string {
  if (s === null || s === undefined) return DASH;
  const t = s.trim();
  return t.length ? t : DASH;
}

/** Parse "YYYY-MM-DD" as a local date. Returns null for anything else. */
export function parseIsoDate(s: string): Date | null {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s.trim());
  if (!m) return null;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]));
  return Number.isNaN(d.getTime()) ? null : d;
}

/** Whole days between an ISO date and now, or null if the date is unusable. */
export function daysSince(iso: string, now = new Date()): number | null {
  const d = parseIsoDate(iso);
  if (!d) return null;
  const start = new Date(now.getFullYear(), now.getMonth(), now.getDate());
  return Math.max(0, Math.round((start.getTime() - d.getTime()) / 86_400_000));
}

const MONTHS = ["Jan", "Feb", "Mar", "Apr", "May", "Jun", "Jul", "Aug", "Sep", "Oct", "Nov", "Dec"];

/** "2026-06-14" → "14 Jun 2026". Empty or invalid → dash. */
export function fmtDate(iso: string): string {
  const d = parseIsoDate(iso);
  if (!d) return fmtText(iso);
  return `${d.getDate()} ${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
}

export function plural(n: number, one: string, many = one + "s"): string {
  return `${n} ${n === 1 ? one : many}`;
}

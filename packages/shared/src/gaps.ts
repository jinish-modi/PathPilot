export interface Requirement {
  skillSlug: string;
  requiredLevel: number; // 1-3
  weight: number;
}
export interface GapItem {
  skillSlug: string;
  have: number; // 0-3
  need: number; // 1-3
  weight: number;
  /** weight * (need - have); how much closing this gap moves readiness. */
  priority: number;
}
export interface GapResult {
  /** 0-100, rounded. */
  readiness: number;
  /** Only real gaps (have < need), highest priority first. */
  gaps: GapItem[];
  /** All requirements incl. already-met ones, for the gap chart. */
  items: GapItem[];
}

/**
 * Readiness = weighted sum of min(have, need) / weighted sum of need.
 * Gaps are sorted by weight * (need - have), ties broken by skill slug for stable output.
 */
export function scoreGaps(skillLevels: Record<string, number>, requirements: Requirement[]): GapResult {
  let got = 0;
  let total = 0;
  const items: GapItem[] = requirements.map((r) => {
    const have = clampLevel(skillLevels[r.skillSlug] ?? 0);
    const need = Math.min(3, Math.max(1, Math.round(r.requiredLevel)));
    got += r.weight * Math.min(have, need);
    total += r.weight * need;
    return { skillSlug: r.skillSlug, have, need, weight: r.weight, priority: r.weight * Math.max(0, need - have) };
  });
  const gaps = items
    .filter((i) => i.have < i.need)
    .sort((a, b) => b.priority - a.priority || a.skillSlug.localeCompare(b.skillSlug));
  const readiness = total === 0 ? 0 : Math.round((got / total) * 100);
  return { readiness, gaps, items };
}

function clampLevel(n: number): number {
  return Math.min(3, Math.max(0, Math.round(n)));
}

/** Weeks needed, clamped to 8-16, from the size of the gap and weekly hours. */
export const HOURS_PER_LEVEL_POINT = 12;
export function suggestWeeks(gaps: GapItem[], hoursPerWeek: number): number {
  const points = gaps.reduce((s, g) => s + (g.need - g.have), 0);
  const effort = points * HOURS_PER_LEVEL_POINT;
  const weeks = Math.ceil(effort / Math.max(1, hoursPerWeek));
  return Math.min(16, Math.max(8, weeks));
}

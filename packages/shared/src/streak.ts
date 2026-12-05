/** Local calendar day (YYYY-MM-DD) for an instant in an IANA timezone. */
export function localDay(date: Date, timeZone: string): string {
  try {
    return new Intl.DateTimeFormat('en-CA', { timeZone, year: 'numeric', month: '2-digit', day: '2-digit' }).format(date);
  } catch {
    return date.toISOString().slice(0, 10);
  }
}

function prevDay(day: string): string {
  const d = new Date(`${day}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - 1);
  return d.toISOString().slice(0, 10);
}

/**
 * Streak = consecutive local days with at least one completed task, ending today.
 * If nothing was done today yet, the streak still counts through yesterday (the day isn't over).
 */
export function computeStreak(doneAt: Date[], now: Date, timeZone: string): number {
  const days = new Set(doneAt.map((d) => localDay(d, timeZone)));
  let cursor = localDay(now, timeZone);
  if (!days.has(cursor)) cursor = prevDay(cursor);
  let streak = 0;
  while (days.has(cursor)) {
    streak++;
    cursor = prevDay(cursor);
  }
  return streak;
}

/** Whole weeks the user is behind: weeks elapsed since start_date minus the highest fully-finished week. */
export function weeksBehind(opts: { startDate: Date; now: Date; totalWeeks: number; weekDone: Record<number, { done: number; total: number }> }): number {
  const elapsed = Math.floor((opts.now.getTime() - opts.startDate.getTime()) / (7 * 86_400_000));
  const dueWeeks = Math.min(opts.totalWeeks, Math.max(0, elapsed)); // weeks fully in the past
  let behind = 0;
  for (let w = 1; w <= dueWeeks; w++) {
    const s = opts.weekDone[w];
    if (s && s.done < s.total) behind++;
  }
  return behind;
}

export function currentWeek(startDate: Date, now: Date, totalWeeks: number): number {
  const elapsed = Math.floor((now.getTime() - startDate.getTime()) / (7 * 86_400_000));
  return Math.min(totalWeeks, Math.max(1, elapsed + 1));
}

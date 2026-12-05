import type { PhaseView, TaskView } from './types';

export const LEVEL_LABELS = ['None', 'Basic', 'Working', 'Strong'] as const;
export const levelLabel = (n: number) => LEVEL_LABELS[Math.max(0, Math.min(3, Math.round(n)))];

export interface WeekGroup {
  week: number;
  tasks: (TaskView & { phaseId: string })[];
  hours: number;
  done: number;
}

/** Tasks of one phase grouped by week, weeks ascending, tasks in their stored order. */
export function groupByWeek(phase: PhaseView): WeekGroup[] {
  const map = new Map<number, WeekGroup>();
  for (const t of phase.tasks) {
    const g = map.get(t.week) ?? { week: t.week, tasks: [], hours: 0, done: 0 };
    g.tasks.push({ ...t, phaseId: phase.id });
    g.hours += t.estHours;
    if (t.done) g.done++;
    map.set(t.week, g);
  }
  return [...map.values()].sort((a, b) => a.week - b.week).map((g) => ({ ...g, tasks: [...g.tasks].sort((a, b) => a.order - b.order), hours: Math.round(g.hours * 10) / 10 }));
}

export function weekRange(phase: PhaseView): string {
  if (!phase.tasks.length) return '';
  const weeks = phase.tasks.map((t) => t.week);
  const lo = Math.min(...weeks), hi = Math.max(...weeks);
  return lo === hi ? `Week ${lo}` : `Weeks ${lo}-${hi}`;
}

export function phaseProgress(phase: PhaseView): { done: number; total: number; percent: number } {
  const total = phase.tasks.length;
  const done = phase.tasks.filter((t) => t.done).length;
  return { done, total, percent: total ? Math.round((done / total) * 100) : 0 };
}

/** Apply a tick locally (optimistic update) and return recomputed totals. */
export function applyTick<T extends { phases: PhaseView[]; progress: { done: number; total: number; percent: number } }>(rm: T, taskId: string, done: boolean): T {
  const phases = rm.phases.map((p) => ({ ...p, tasks: p.tasks.map((t) => (t.id === taskId ? { ...t, done, doneAt: done ? new Date().toISOString() : null } : t)) }));
  const all = phases.flatMap((p) => p.tasks);
  const d = all.filter((t) => t.done).length;
  return { ...rm, phases, progress: { done: d, total: all.length, percent: all.length ? Math.round((d / all.length) * 100) : 0 } };
}

export const plural = (n: number, one: string, many = `${one}s`) => `${n} ${n === 1 ? one : many}`;

export const TYPE_LABEL: Record<string, string> = { course: 'Course', doc: 'Docs', video: 'Video', book: 'Book' };

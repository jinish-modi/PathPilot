import { applyTick, groupByWeek, levelLabel, phaseProgress, plural, weekRange } from './roadmap';
import type { PhaseView, TaskView } from './types';

const task = (id: string, week: number, order: number, done = false, estHours = 2): TaskView => ({ id, week, order, title: id, why: 'w', estHours, done, doneAt: done ? 'x' : null, resource: null });
const phase: PhaseView = { id: 'p1', order: 1, title: 'P', goal: 'g', project: { title: 't', brief: 'b', acceptance: [] }, tasks: [task('c', 2, 2), task('a', 1, 1, true), task('b', 1, 2), task('d', 2, 1, true, 1.5)] };

describe('roadmap helpers', () => {
  it('groups by week ascending with ordered tasks, hours and done counts', () => {
    const g = groupByWeek(phase);
    expect(g.map((x) => x.week)).toEqual([1, 2]);
    expect(g[0].tasks.map((t) => t.id)).toEqual(['a', 'b']);
    expect(g[1].tasks.map((t) => t.id)).toEqual(['d', 'c']);
    expect(g[1].hours).toBe(3.5);
    expect(g.map((x) => x.done)).toEqual([1, 1]);
    expect(g[0].tasks[0].phaseId).toBe('p1');
  });
  it('week range and phase progress', () => {
    expect(weekRange(phase)).toBe('Weeks 1-2');
    expect(weekRange({ ...phase, tasks: [task('x', 5, 1)] })).toBe('Week 5');
    expect(weekRange({ ...phase, tasks: [] })).toBe('');
    expect(phaseProgress(phase)).toEqual({ done: 2, total: 4, percent: 50 });
    expect(phaseProgress({ ...phase, tasks: [] })).toEqual({ done: 0, total: 0, percent: 0 });
  });
  it('applyTick updates one task and recomputes progress without mutating', () => {
    const rm = { phases: [phase], progress: { done: 2, total: 4, percent: 50 } };
    const next = applyTick(rm, 'c', true);
    expect(next.progress).toEqual({ done: 3, total: 4, percent: 75 });
    expect(next.phases[0].tasks.find((t) => t.id === 'c')?.done).toBe(true);
    expect(rm.phases[0].tasks.find((t) => t.id === 'c')?.done).toBe(false);
    expect(applyTick(next, 'a', false).progress.done).toBe(2);
    expect(applyTick(rm, 'nope', true).progress.done).toBe(2);
  });
  it('labels and plurals', () => {
    expect([0, 1, 2, 3, 9, -1].map(levelLabel)).toEqual(['None', 'Basic', 'Working', 'Strong', 'Strong', 'None']);
    expect(plural(1, 'week')).toBe('1 week');
    expect(plural(2, 'week')).toBe('2 weeks');
  });
});

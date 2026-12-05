import type { PhaseView, TaskView } from '@/lib/types';
import { groupByWeek, phaseProgress, weekRange } from '@/lib/roadmap';
import { Badge } from './ui/badge';
import { Card, CardContent, CardHeader } from './ui/card';
import { Progress } from './ui/progress';
import { TaskItem } from './task-item';

export function PhaseCard({ phase, currentWeek, onToggle, busyIds }: { phase: PhaseView; currentWeek: number | null; onToggle: (t: TaskView, done: boolean) => void; busyIds: Set<string> }) {
  const prog = phaseProgress(phase);
  const weeks = groupByWeek(phase);
  return (
    <Card aria-labelledby={`phase-${phase.id}`}>
      <CardHeader>
        <div className="flex flex-wrap items-center gap-2">
          <Badge tone="brand">Phase {phase.order}</Badge>
          <span className="text-sm text-slate-600">{weekRange(phase)}</span>
        </div>
        <h3 id={`phase-${phase.id}`} className="mt-2 text-lg font-semibold">{phase.title}</h3>
        <p className="text-sm text-slate-600">{phase.goal}</p>
        <div className="mt-3 flex items-center gap-3">
          <Progress value={prog.percent} label={`${phase.title} progress`} />
          <span className="whitespace-nowrap text-sm text-slate-600">{prog.done}/{prog.total}</span>
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {weeks.map((w) => (
          <section key={w.week} aria-label={`Week ${w.week}`}>
            <h4 className="mb-2 flex flex-wrap items-center gap-2 text-sm font-semibold text-slate-800">
              Week {w.week} {w.week === currentWeek && <Badge tone="green">This week</Badge>}
              <span className="font-normal text-slate-500">{w.hours}h · {w.done}/{w.tasks.length} done</span>
            </h4>
            <ul className="space-y-2">
              {w.tasks.map((t) => <TaskItem key={t.id} task={t} busy={busyIds.has(t.id)} onToggle={(d) => onToggle(t, d)} />)}
            </ul>
          </section>
        ))}
        <div className="rounded-lg border border-dashed border-brand-300 bg-brand-50 p-4">
          <p className="text-xs font-semibold uppercase tracking-wide text-brand-800">Phase project</p>
          <p className="mt-1 font-semibold">{phase.project.title}</p>
          <p className="mt-1 text-sm text-slate-700">{phase.project.brief}</p>
          {phase.project.acceptance.length > 0 && (
            <ul className="mt-2 list-disc space-y-1 pl-5 text-sm text-slate-700">
              {phase.project.acceptance.map((a, i) => <li key={i}>{a}</li>)}
            </ul>
          )}
        </div>
      </CardContent>
    </Card>
  );
}

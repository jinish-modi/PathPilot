import { ExternalLink } from 'lucide-react';
import type { TaskView } from '@/lib/types';
import { TYPE_LABEL } from '@/lib/roadmap';
import { cn } from '@/lib/cn';
import { Badge } from './ui/badge';

export function TaskItem({ task, onToggle, busy }: { task: TaskView; onToggle: (done: boolean) => void; busy?: boolean }) {
  const id = `task-${task.id}`;
  return (
    <li className={cn('flex gap-3 rounded-lg border p-3', task.done ? 'border-emerald-200 bg-emerald-50/60' : 'border-slate-200 bg-white')}>
      <input id={id} type="checkbox" checked={task.done} disabled={busy} onChange={(e) => onToggle(e.target.checked)} className="mt-1 h-5 w-5 shrink-0 cursor-pointer accent-brand-600" />
      <div className="min-w-0 flex-1">
        <label htmlFor={id} className={cn('block cursor-pointer font-medium', task.done && 'text-slate-500 line-through')}>{task.title}</label>
        <p className="mt-0.5 text-sm text-slate-600">{task.why}</p>
        <div className="mt-2 flex flex-wrap items-center gap-2 text-sm">
          <Badge>{task.estHours}h</Badge>
          {task.resource && (
            <>
              <Badge tone="brand">{TYPE_LABEL[task.resource.type] ?? task.resource.type}</Badge>
              <a href={task.resource.url} target="_blank" rel="noopener noreferrer" className="inline-flex min-h-6 items-center gap-1 break-words text-brand-700 underline underline-offset-2 hover:text-brand-900">
                {task.resource.title} <ExternalLink aria-hidden className="h-3.5 w-3.5 shrink-0" />
                <span className="sr-only">(opens in a new tab)</span>
              </a>
              <span className="text-slate-500">{task.resource.provider}</span>
            </>
          )}
        </div>
      </div>
    </li>
  );
}

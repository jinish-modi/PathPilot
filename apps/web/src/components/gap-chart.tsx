import type { Gap } from '@/lib/types';
import { levelLabel } from '@/lib/roadmap';

/** Horizontal bars: filled part = what you have, track = what the role needs. */
export function GapChart({ items }: { items: Gap[] }) {
  if (!items.length) return <p className="text-sm text-slate-600">No skills to compare.</p>;
  return (
    <ul className="space-y-3" aria-label="Skill gaps">
      {items.map((g) => (
        <li key={g.skillSlug}>
          <div className="mb-1 flex flex-wrap items-baseline justify-between gap-x-2 text-sm">
            <span className="font-medium text-slate-900">{g.skillName}</span>
            <span className="text-slate-600">{levelLabel(g.have)} → {levelLabel(g.need)}{g.have >= g.need ? ' ✓' : ''}</span>
          </div>
          <div className="relative h-2.5 rounded-full bg-slate-200" role="img" aria-label={`${g.skillName}: you ${g.have} of ${g.need} needed`}>
            <div className="absolute inset-y-0 left-0 rounded-full bg-brand-600" style={{ width: `${Math.min(100, (g.have / 3) * 100)}%` }} />
            <div className="absolute inset-y-[-3px] w-0.5 bg-slate-900" style={{ left: `calc(${Math.min(100, (g.need / 3) * 100)}% - 1px)` }} />
          </div>
        </li>
      ))}
    </ul>
  );
}

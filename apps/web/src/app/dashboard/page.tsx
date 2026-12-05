'use client';
import { Flame } from 'lucide-react';
import Link from 'next/link';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { Badge } from '@/components/ui/badge';
import { buttonStyles } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { useAuth } from '@/lib/auth';
import { plural } from '@/lib/roadmap';
import { useAsync } from '@/lib/use-async';
import { useRequireAuth } from '@/lib/use-guard';

export default function Dashboard() {
  const ok = useRequireAuth();
  const { api } = useAuth();
  const progress = useAsync(() => api.progress(), [], ok);
  const list = useAsync(() => api.listRoadmaps(), [], ok);

  if (!ok || progress.loading || list.loading) return <Loading />;
  if (progress.error) return <Page><ErrorBox message={progress.error} onRetry={progress.reload} /></Page>;
  if (list.error) return <Page><ErrorBox message={list.error} onRetry={list.reload} /></Page>;
  const p = progress.data!;
  const roadmaps = list.data!;

  return (
    <Page>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h1 className="text-2xl font-bold">Your dashboard</h1>
        <Link href="/start" className={buttonStyles()}>New roadmap</Link>
      </div>

      {p.roadmapId ? (
        <Card className="mt-6">
          <CardHeader>
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-lg font-semibold">{p.roleTitle}</h2>
              {p.streak > 0 && <span className="inline-flex items-center gap-1 text-sm font-medium text-amber-700"><Flame aria-hidden className="h-4 w-4" /> {plural(p.streak, 'day')} streak</span>}
            </div>
            <div className="mt-3 flex items-center gap-3"><Progress value={p.percent} label="Progress" /><span className="whitespace-nowrap text-sm">{p.done}/{p.total}</span></div>
            {p.weeksBehind > 0 && <Badge tone="amber" className="mt-3">{plural(p.weeksBehind, 'week')} behind</Badge>}
          </CardHeader>
          <CardContent>
            <h3 className="text-sm font-semibold text-slate-800">This week{p.currentWeek ? ` (week ${p.currentWeek}${p.totalWeeks ? ` of ${p.totalWeeks}` : ''})` : ''}</h3>
            {p.thisWeek.length === 0 ? <p className="mt-2 text-sm text-slate-600">Nothing scheduled this week.</p> : (
              <ul className="mt-2 space-y-1.5 text-sm">
                {p.thisWeek.map((t) => (
                  <li key={t.id} className="flex items-baseline gap-2">
                    <span aria-hidden>{t.done ? '✅' : '⬜'}</span>
                    <span className={t.done ? 'text-slate-500 line-through' : ''}>{t.title} <span className="text-slate-500">({t.estHours}h)</span></span>
                    <span className="sr-only">{t.done ? 'done' : 'not done'}</span>
                  </li>
                ))}
              </ul>
            )}
            <Link href={`/roadmap/${p.roadmapId}`} className={`${buttonStyles({ variant: 'outline' })} mt-4`}>Open roadmap</Link>
          </CardContent>
        </Card>
      ) : (
        <Card className="mt-6"><CardContent className="py-10 text-center"><p className="text-slate-700">You do not have a roadmap yet.</p><Link href="/start" className={`${buttonStyles()} mt-4`}>Create your first roadmap</Link></CardContent></Card>
      )}

      {roadmaps.length > 0 && (
        <section className="mt-8" aria-labelledby="all">
          <h2 id="all" className="text-lg font-semibold">All roadmaps</h2>
          <ul className="mt-3 space-y-2">
            {roadmaps.map((r) => (
              <li key={r.id}>
                <Link href={`/roadmap/${r.id}`} className="flex flex-wrap items-center justify-between gap-2 rounded-lg border border-slate-200 bg-white px-4 py-3 hover:border-brand-400">
                  <span className="font-medium">{r.roleTitle ?? 'Custom goal'}</span>
                  <span className="flex items-center gap-2 text-sm text-slate-600">
                    {r.status !== 'ready' && <Badge tone={r.status === 'failed' ? 'red' : 'amber'}>{r.status}</Badge>}
                    {r.status === 'ready' && `${r.progress.percent}% done`} · {new Date(r.createdAt).toLocaleDateString()}
                  </span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      )}
    </Page>
  );
}

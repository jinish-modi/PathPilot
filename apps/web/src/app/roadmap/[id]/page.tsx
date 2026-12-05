'use client';
import { Flame, RefreshCw } from 'lucide-react';
import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useCallback, useEffect, useRef, useState } from 'react';
import { GapChart } from '@/components/gap-chart';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { PhaseCard } from '@/components/phase-card';
import { ReadinessRing } from '@/components/readiness-ring';
import { Alert } from '@/components/ui/alert';
import { Button, buttonStyles } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Progress } from '@/components/ui/progress';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth';
import { applyTick, plural } from '@/lib/roadmap';
import type { RoadmapView, TaskView } from '@/lib/types';
import { useRequireAuth } from '@/lib/use-guard';

const STAGES: Record<string, string> = { queued: 'Waiting in line', parse: 'Reading your CV', gaps: 'Finding your skill gaps', retrieve: 'Searching free resources', plan: 'Writing your week-by-week plan', validate: 'Checking the plan', save: 'Saving' };

export default function RoadmapPage() {
  const ok = useRequireAuth();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();
  const [rm, setRm] = useState<RoadmapView | null>(null);
  const [loadErr, setLoadErr] = useState<string | null>(null);
  const [streak, setStreak] = useState<number | null>(null);
  const [busy, setBusy] = useState<Set<string>>(new Set());
  const [toast, setToast] = useState<string | null>(null);
  const [replanning, setReplanning] = useState(false);
  const [retrying, setRetrying] = useState(false);
  const rmRef = useRef<RoadmapView | null>(null);
  rmRef.current = rm;

  const load = useCallback(async () => {
    try { setRm(await api.getRoadmap(id)); setLoadErr(null); } catch (e) { setLoadErr(e instanceof Error ? e.message : 'Could not load the roadmap.'); }
  }, [api, id]);

  useEffect(() => { if (ok) void load(); }, [ok, load]);

  // Poll while the plan is being generated.
  useEffect(() => {
    if (!rm || rm.status !== 'queued') return;
    const t = setInterval(() => { void load(); }, 1500);
    return () => clearInterval(t);
  }, [rm, load]);

  useEffect(() => { if (rm?.status === 'ready') api.progress().then((p) => setStreak(p.streak)).catch(() => undefined); }, [rm?.status, rm?.version, api]);

  async function toggle(t: TaskView, done: boolean) {
    const before = rmRef.current;
    if (!before) return;
    setBusy((s) => new Set(s).add(t.id));
    setRm(applyTick(before, t.id, done));
    try {
      const r = await api.setTask(t.id, done);
      setStreak(r.streak);
      setRm((cur) => (cur ? { ...cur, progress: r.progress } : cur));
    } catch (e) {
      setRm((cur) => (cur ? applyTick(cur, t.id, !done) : cur));
      setToast(e instanceof Error ? e.message : 'Could not save that change.');
    } finally {
      setBusy((s) => { const n = new Set(s); n.delete(t.id); return n; });
    }
  }

  async function replan() {
    setReplanning(true);
    try { await api.replan(id); await load(); }
    catch (e) { setToast(e instanceof Error ? e.message : 'Re-plan failed.'); }
    finally { setReplanning(false); }
  }

  async function retry() {
    if (!rm) return;
    setRetrying(true);
    try {
      const r = await api.createRoadmap(rm.roleSlug ? { profileId: rm.profileId, roleSlug: rm.roleSlug, hoursPerWeek: rm.hoursPerWeek } : { profileId: rm.profileId, customGoal: rm.customGoal ?? '', hoursPerWeek: rm.hoursPerWeek });
      router.push(`/roadmap/${r.id}`);
    } catch (e) { setToast(e instanceof Error ? e.message : 'Could not retry.'); } finally { setRetrying(false); }
  }

  if (!ok) return <Loading />;
  if (loadErr && !rm) return <Page><ErrorBox message={loadErr} onRetry={load} /></Page>;
  if (!rm) return <Loading label="Loading your roadmap" />;

  if (rm.status === 'queued') {
    return (
      <Page>
        <Card className="mx-auto max-w-lg"><CardContent className="py-10 text-center" role="status" aria-live="polite">
          <Spinner className="mx-auto h-8 w-8 text-brand-600" />
          <h1 className="mt-4 text-xl font-semibold">Building your roadmap</h1>
          <p className="mt-1 text-slate-600">{STAGES[rm.stage ?? 'queued'] ?? 'Working'}…</p>
          <p className="mt-4 text-sm text-slate-500">This usually takes under a minute. You can leave and come back; it will keep going.</p>
        </CardContent></Card>
      </Page>
    );
  }

  if (rm.status === 'failed') {
    return (
      <Page>
        <Card className="mx-auto max-w-lg"><CardContent className="py-8" role="alert">
          <h1 className="text-xl font-semibold">We could not build that roadmap</h1>
          <p className="mt-2 text-slate-600">{rm.error ?? 'Something went wrong while generating your plan.'} This attempt did not count towards your daily limit.</p>
          {toast && <Alert tone="error" className="mt-4">{toast}</Alert>}
          <div className="mt-6 flex flex-wrap gap-3">
            <Button onClick={retry} disabled={retrying}>{retrying ? <><Spinner /> Retrying…</> : 'Try again'}</Button>
            <Link href={`/profile/${rm.profileId}`} className={buttonStyles({ variant: 'outline' })}>Change my goal</Link>
          </div>
        </CardContent></Card>
      </Page>
    );
  }

  const title = rm.roleTitle ?? rm.customGoal ?? 'Your roadmap';
  return (
    <Page>
      {toast && <Alert tone="error" className="mb-4 flex items-center justify-between gap-3"><span>{toast}</span><button className="underline" onClick={() => setToast(null)}>Dismiss</button></Alert>}
      <div className="flex flex-col gap-6 sm:flex-row sm:items-center">
        {rm.readiness !== null && <ReadinessRing value={rm.readiness} />}
        <div className="min-w-0 flex-1">
          <h1 className="text-2xl font-bold">{title}</h1>
          <p className="mt-1 text-slate-600">{rm.totalWeeks ? `${plural(rm.totalWeeks, 'week')} · ` : ''}{rm.hoursPerWeek}h per week{rm.currentWeek ? ` · you are in week ${rm.currentWeek}` : ''}</p>
          {rm.summary && <p className="mt-2 text-slate-700">{rm.summary}</p>}
          <div className="mt-3 flex items-center gap-3">
            <Progress value={rm.progress.percent} label="Overall progress" />
            <span className="whitespace-nowrap text-sm text-slate-700">{rm.progress.done}/{rm.progress.total} tasks</span>
          </div>
          {streak !== null && streak > 0 && <p className="mt-2 inline-flex items-center gap-1 text-sm font-medium text-amber-700"><Flame aria-hidden className="h-4 w-4" /> {plural(streak, 'day')} streak</p>}
        </div>
      </div>

      {rm.weeksBehind > 0 && (
        <Alert tone="warn" className="mt-6 flex flex-wrap items-center justify-between gap-3">
          <span>You are {plural(rm.weeksBehind, 'week')} behind. Re-plan to squeeze what is left into a realistic schedule, keeping the work you have already done.</span>
          <Button size="sm" onClick={replan} disabled={replanning}>{replanning ? <Spinner /> : <RefreshCw aria-hidden className="h-4 w-4" />} Re-plan</Button>
        </Alert>
      )}

      {rm.gaps.length > 0 && (
        <Card className="mt-6"><CardHeader><h2 className="text-lg font-semibold">Where you stand</h2></CardHeader><CardContent><GapChart items={rm.gaps} /></CardContent></Card>
      )}

      <h2 className="mt-8 text-xl font-semibold">Your plan</h2>
      <div className="mt-3 space-y-6">
        {rm.phases.map((ph) => <PhaseCard key={ph.id} phase={ph} currentWeek={rm.currentWeek} onToggle={toggle} busyIds={busy} />)}
      </div>

      {rm.weeksBehind === 0 && (
        <div className="mt-8 text-center"><Button variant="outline" onClick={replan} disabled={replanning}>{replanning ? <Spinner /> : <RefreshCw aria-hidden className="h-4 w-4" />} Re-plan from here</Button></div>
      )}
    </Page>
  );
}

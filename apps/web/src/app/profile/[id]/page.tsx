'use client';
import { Plus, X } from 'lucide-react';
import { useParams, useRouter } from 'next/navigation';
import { useEffect, useMemo, useState } from 'react';
import { GapChart } from '@/components/gap-chart';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { ReadinessRing } from '@/components/readiness-ring';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth';
import { LEVEL_LABELS } from '@/lib/roadmap';
import type { GapPreview, ProfileView } from '@/lib/types';
import { useAsync } from '@/lib/use-async';
import { useRequireAuth } from '@/lib/use-guard';

type Sk = { slug: string; name: string; level: number };
const CUSTOM = '__custom__';

export default function ProfilePage() {
  const ok = useRequireAuth();
  const { api } = useAuth();
  const router = useRouter();
  const { id } = useParams<{ id: string }>();

  const profile = useAsync(() => api.getProfile(id), [id], ok);
  const roles = useAsync(() => api.roles(), [], ok);
  const catalog = useAsync(() => api.skills(), [], ok);

  const [skills, setSkills] = useState<Sk[]>([]);
  const [dirty, setDirty] = useState(false);
  const [goal, setGoal] = useState<string>('');
  const [custom, setCustom] = useState('');
  const [hours, setHours] = useState(10);
  const [preview, setPreview] = useState<GapPreview | null>(null);
  const [previewErr, setPreviewErr] = useState<string | null>(null);
  const [previewing, setPreviewing] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);
  const [addSlug, setAddSlug] = useState('');

  useEffect(() => {
    if (profile.data) { setSkills(profile.data.skills.map(({ slug, name, level }) => ({ slug, name, level }))); setDirty(false); }
  }, [profile.data]);
  useEffect(() => { if (!goal && roles.data?.length) setGoal(roles.data[0].slug); }, [roles.data, goal]);

  async function refreshPreview(role: string) {
    setPreviewing(true);
    setPreviewErr(null);
    try { setPreview(await api.gaps(id, role)); } catch (e) { setPreviewErr(e instanceof Error ? e.message : 'Could not load gaps.'); } finally { setPreviewing(false); }
  }
  useEffect(() => {
    if (ok && profile.data && goal && goal !== CUSTOM) void refreshPreview(goal);
  }, [ok, profile.data, goal]);

  const addable = useMemo(() => (catalog.data ?? []).filter((c) => !skills.some((s) => s.slug === c.slug)), [catalog.data, skills]);

  async function save(): Promise<ProfileView | null> {
    if (!dirty) return profile.data;
    const updated = await api.patchProfile(id, { skills: skills.map((s) => ({ slug: s.slug, level: s.level as 0 | 1 | 2 | 3 })) });
    profile.setData(updated);
    return updated;
  }

  async function onSave() {
    setBusy(true); setErr(null);
    try { await save(); } catch (e) { setErr(e instanceof Error ? e.message : 'Could not save.'); } finally { setBusy(false); }
  }

  async function onGenerate() {
    setErr(null);
    const goalOk = goal === CUSTOM ? custom.trim().length >= 3 : !!goal;
    if (!goalOk) return setErr('Describe your goal in at least 3 characters.');
    if (!Number.isInteger(hours) || hours < 3 || hours > 40) return setErr('Hours per week must be a whole number between 3 and 40.');
    setBusy(true);
    try {
      await save();
      const r = await api.createRoadmap(goal === CUSTOM ? { profileId: id, customGoal: custom.trim(), hoursPerWeek: hours } : { profileId: id, roleSlug: goal, hoursPerWeek: hours });
      router.push(`/roadmap/${r.id}`);
    } catch (e) { setErr(e instanceof Error ? e.message : 'Could not create your roadmap.'); setBusy(false); }
  }

  if (!ok || profile.loading || roles.loading || catalog.loading) return <Loading />;
  if (profile.error) return <Page><ErrorBox message={profile.error} onRetry={profile.reload} /></Page>;
  if (roles.error) return <Page><ErrorBox message={roles.error} onRetry={roles.reload} /></Page>;
  const p = profile.data!;

  return (
    <Page>
      <h1 className="text-2xl font-bold">{p.name ? `${p.name.split(' ')[0]}, here is what we found` : 'Here is what we found'}</h1>
      <p className="mt-1 text-slate-600">{p.currentRole ?? 'Role not detected'} · {p.yearsExperience} yrs experience. Fix anything we got wrong; your plan is built from these levels.</p>
      {p.reused && <Alert className="mt-4">We recognised this CV from before and reused the earlier analysis.</Alert>}

      <div className="mt-6 grid gap-6 lg:grid-cols-2">
        <Card>
          <CardHeader><h2 className="text-lg font-semibold">Your skills</h2></CardHeader>
          <CardContent>
            {skills.length === 0 && <p className="text-sm text-slate-600">No skills detected. Add some below.</p>}
            <ul className="space-y-2">
              {skills.map((s) => (
                <li key={s.slug} className="flex items-center gap-2">
                  <span className="min-w-0 flex-1 truncate text-sm font-medium" title={s.name}>{s.name}</span>
                  <label className="sr-only" htmlFor={`lvl-${s.slug}`}>Level for {s.name}</label>
                  <select id={`lvl-${s.slug}`} value={s.level} onChange={(e) => { setSkills(skills.map((x) => (x.slug === s.slug ? { ...x, level: Number(e.target.value) } : x))); setDirty(true); }} className="rounded-lg border border-slate-300 px-2 py-1.5 text-sm">
                    {LEVEL_LABELS.map((l, i) => <option key={l} value={i}>{l}</option>)}
                  </select>
                  <button type="button" aria-label={`Remove ${s.name}`} onClick={() => { setSkills(skills.filter((x) => x.slug !== s.slug)); setDirty(true); }} className="rounded p-2 text-slate-500 hover:bg-slate-100 hover:text-red-700"><X aria-hidden className="h-4 w-4" /></button>
                </li>
              ))}
            </ul>
            <div className="mt-4 flex gap-2">
              <label htmlFor="add-skill" className="sr-only">Add a skill</label>
              <select id="add-skill" value={addSlug} onChange={(e) => setAddSlug(e.target.value)} className="min-w-0 flex-1 rounded-lg border border-slate-300 px-2 py-2 text-sm">
                <option value="">Add a skill…</option>
                {addable.map((c) => <option key={c.slug} value={c.slug}>{c.name}</option>)}
              </select>
              <Button variant="outline" size="sm" disabled={!addSlug} onClick={() => { const c = addable.find((x) => x.slug === addSlug); if (c) { setSkills([...skills, { slug: c.slug, name: c.name, level: 1 }]); setDirty(true); setAddSlug(''); } }}><Plus aria-hidden className="h-4 w-4" /> Add</Button>
            </div>
            {dirty && <Button className="mt-4" size="sm" onClick={onSave} disabled={busy}>Save skill changes</Button>}
          </CardContent>
        </Card>

        <Card>
          <CardHeader><h2 className="text-lg font-semibold">Your goal</h2></CardHeader>
          <CardContent className="space-y-4">
            <div>
              <label htmlFor="goal" className="block text-sm font-medium">Target role</label>
              <select id="goal" value={goal} onChange={(e) => setGoal(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">
                {roles.data!.map((r) => <option key={r.slug} value={r.slug}>{r.title}</option>)}
                <option value={CUSTOM}>Something else (describe it)…</option>
              </select>
              {goal !== CUSTOM && <p className="mt-1 text-sm text-slate-600">{roles.data!.find((r) => r.slug === goal)?.description}</p>}
            </div>
            {goal === CUSTOM && (
              <div>
                <label htmlFor="custom" className="block text-sm font-medium">Describe your goal</label>
                <input id="custom" maxLength={120} value={custom} onChange={(e) => setCustom(e.target.value)} placeholder="e.g. Data engineer at a fintech" className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
              </div>
            )}
            <div>
              <label htmlFor="hours" className="block text-sm font-medium">Hours per week you can study</label>
              <input id="hours" type="number" min={3} max={40} step={1} value={Number.isNaN(hours) ? '' : hours} onChange={(e) => setHours(e.target.value === '' ? NaN : Number(e.target.value))} className="mt-1 w-28 rounded-lg border border-slate-300 px-3 py-2" />
            </div>
            {goal !== CUSTOM && (
              <div aria-live="polite">
                {previewing && <p className="flex items-center gap-2 text-sm text-slate-600"><Spinner /> Comparing…</p>}
                {previewErr && <ErrorBox message={previewErr} />}
                {preview && !previewing && (
                  <div className="flex items-center gap-4"><ReadinessRing value={preview.readiness} /><p className="text-sm text-slate-700">You already cover <strong>{Math.round(preview.readiness)}%</strong> of what {preview.role.title} roles ask for. {preview.gaps.length} {preview.gaps.length === 1 ? 'skill' : 'skills'} to grow.</p></div>
                )}
              </div>
            )}
          </CardContent>
        </Card>
      </div>

      {preview && goal !== CUSTOM && !previewing && (
        <Card className="mt-6"><CardHeader><h2 className="text-lg font-semibold">Skill gaps vs {preview.role.title}</h2></CardHeader><CardContent><GapChart items={preview.items.filter((g) => g.need > 0)} /></CardContent></Card>
      )}

      {err && <Alert tone="error" className="mt-6">{err}</Alert>}
      <div className="mt-6 flex justify-end">
        <Button size="lg" onClick={onGenerate} disabled={busy} className="w-full sm:w-auto">{busy ? <><Spinner /> Working…</> : 'Generate my roadmap'}</Button>
      </div>
    </Page>
  );
}

'use client';
import { ExternalLink } from 'lucide-react';
import { useEffect, useState } from 'react';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { Alert } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { createApi } from '@/lib/api';
import { useAuth } from '@/lib/auth';
import { LEVEL_LABELS, TYPE_LABEL } from '@/lib/roadmap';
import { useAsync } from '@/lib/use-async';

const publicApi = createApi(async () => ({}));

export default function ResourcesPage() {
  const { api, signedIn } = useAuth();
  const [skill, setSkill] = useState('');
  const [level, setLevel] = useState(0);
  const skills = useAsync(() => publicApi.skills(), [], true);
  const list = useAsync(() => publicApi.resources({ skill: skill || undefined, level: level || undefined }), [skill, level], true);

  const [title, setTitle] = useState('');
  const [url, setUrl] = useState('');
  const [sSkill, setSSkill] = useState('');
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => { setMsg(null); }, [signedIn]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    setBusy(true); setMsg(null);
    try {
      const r = await api.suggestResource({ title: title.trim(), url: url.trim(), ...(sSkill ? { skill: sSkill } : {}) });
      setMsg({ tone: 'ok', text: r.status === 'exists' ? 'We already have that one. Thanks!' : 'Thanks! Your suggestion will be reviewed.' });
      setTitle(''); setUrl('');
    } catch (e2) { setMsg({ tone: 'error', text: e2 instanceof Error ? e2.message : 'Could not send.' }); } finally { setBusy(false); }
  }

  return (
    <Page>
      <h1 className="text-2xl font-bold">Free resource library</h1>
      <p className="mt-1 text-slate-600">Every resource PathPilot can put in a plan: free, and checked nightly for dead links.</p>
      <div className="mt-4 flex flex-wrap gap-3">
        <div><label htmlFor="f-skill" className="block text-sm font-medium">Skill</label>
          <select id="f-skill" value={skill} onChange={(e) => setSkill(e.target.value)} className="mt-1 rounded-lg border border-slate-300 px-3 py-2"><option value="">All skills</option>{skills.data?.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}</select></div>
        <div><label htmlFor="f-level" className="block text-sm font-medium">Level</label>
          <select id="f-level" value={level} onChange={(e) => setLevel(Number(e.target.value))} className="mt-1 rounded-lg border border-slate-300 px-3 py-2"><option value={0}>Any</option>{[1, 2, 3].map((l) => <option key={l} value={l}>{LEVEL_LABELS[l]}</option>)}</select></div>
      </div>

      <div className="mt-6" aria-live="polite">
        {list.loading ? <Loading /> : list.error ? <ErrorBox message={list.error} onRetry={list.reload} /> : list.data!.length === 0 ? <p className="text-slate-600">No resources match.</p> : (
          <ul className="grid gap-3 sm:grid-cols-2">
            {list.data!.map((r) => (
              <li key={r.id} className="rounded-lg border border-slate-200 bg-white p-4">
                <a href={r.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-start gap-1 font-medium text-brand-700 underline underline-offset-2">{r.title}<ExternalLink aria-hidden className="mt-1 h-3.5 w-3.5 shrink-0" /><span className="sr-only">(opens in a new tab)</span></a>
                <p className="mt-1 text-sm text-slate-600">{r.description}</p>
                <div className="mt-2 flex flex-wrap gap-2"><Badge tone="brand">{TYPE_LABEL[r.type] ?? r.type}</Badge><Badge>{LEVEL_LABELS[r.level]}</Badge><Badge>{r.estHours}h</Badge><span className="text-sm text-slate-500">{r.provider}</span></div>
              </li>
            ))}
          </ul>
        )}
      </div>

      <Card className="mt-10 max-w-xl"><CardHeader><h2 className="text-lg font-semibold">Suggest a free resource</h2></CardHeader><CardContent>
        {!signedIn ? <p className="text-sm text-slate-600">Sign in to suggest a resource.</p> : (
          <form onSubmit={submit} className="space-y-3">
            <div><label htmlFor="s-title" className="block text-sm font-medium">Title</label><input id="s-title" required minLength={3} maxLength={160} value={title} onChange={(e) => setTitle(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></div>
            <div><label htmlFor="s-url" className="block text-sm font-medium">Link</label><input id="s-url" type="url" required maxLength={500} value={url} onChange={(e) => setUrl(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></div>
            <div><label htmlFor="s-skill" className="block text-sm font-medium">Skill (optional)</label><select id="s-skill" value={sSkill} onChange={(e) => setSSkill(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2"><option value="">Not sure</option>{skills.data?.map((s) => <option key={s.slug} value={s.slug}>{s.name}</option>)}</select></div>
            {msg && <Alert tone={msg.tone}>{msg.text}</Alert>}
            <Button type="submit" disabled={busy}>{busy ? 'Sending…' : 'Suggest'}</Button>
          </form>
        )}
      </CardContent></Card>
    </Page>
  );
}

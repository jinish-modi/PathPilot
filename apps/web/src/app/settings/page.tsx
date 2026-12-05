'use client';
import { useEffect, useState } from 'react';
import { useRouter } from 'next/navigation';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';
import { useAsync } from '@/lib/use-async';
import { useRequireAuth } from '@/lib/use-guard';

function timezones(): string[] {
  const f = (Intl as unknown as { supportedValuesOf?: (k: string) => string[] }).supportedValuesOf;
  return f ? f('timeZone') : ['UTC'];
}

export default function SettingsPage() {
  const ok = useRequireAuth();
  const { api, signOut, email } = useAuth();
  const router = useRouter();
  const me = useAsync(() => api.me(), [], ok);
  const [name, setName] = useState('');
  const [tz, setTz] = useState('UTC');
  const [nudge, setNudge] = useState(true);
  const [msg, setMsg] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [saving, setSaving] = useState(false);
  const [confirm, setConfirm] = useState<'data' | 'account' | null>(null);

  useEffect(() => { if (me.data) { setName(me.data.name ?? ''); setTz(me.data.timezone); setNudge(me.data.nudgeOptIn); } }, [me.data]);

  if (!ok || me.loading) return <Loading />;
  if (me.error) return <Page><ErrorBox message={me.error} onRetry={me.reload} /></Page>;

  async function save(e: React.FormEvent) {
    e.preventDefault(); setSaving(true); setMsg(null);
    try { me.setData(await api.patchMe({ name: name.trim() || null, timezone: tz, nudgeOptIn: nudge })); setMsg({ tone: 'ok', text: 'Saved.' }); }
    catch (e2) { setMsg({ tone: 'error', text: e2 instanceof Error ? e2.message : 'Could not save.' }); } finally { setSaving(false); }
  }
  async function doDelete(kind: 'data' | 'account') {
    setMsg(null);
    try {
      if (kind === 'data') { await api.deleteData(); setConfirm(null); setMsg({ tone: 'ok', text: 'Your CVs, roadmaps and progress were deleted.' }); }
      else { await api.deleteAccount(); await signOut(); router.push('/'); }
    } catch (e) { setMsg({ tone: 'error', text: e instanceof Error ? e.message : 'Deletion failed.' }); }
  }

  const zones = timezones();
  return (
    <Page>
      <h1 className="text-2xl font-bold">Settings</h1>
      <p className="mt-1 text-slate-600">Signed in as {me.data!.email ?? email}</p>
      {msg && <Alert tone={msg.tone} className="mt-4">{msg.text}</Alert>}

      <Card className="mt-6 max-w-xl"><CardHeader><h2 className="text-lg font-semibold">Profile and reminders</h2></CardHeader><CardContent>
        <form onSubmit={save} className="space-y-4">
          <div><label htmlFor="name" className="block text-sm font-medium">Display name</label><input id="name" value={name} maxLength={80} onChange={(e) => setName(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" /></div>
          <div><label htmlFor="tz" className="block text-sm font-medium">Time zone</label>
            <select id="tz" value={tz} onChange={(e) => setTz(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2">{(zones.includes(tz) ? zones : [tz, ...zones]).map((z) => <option key={z}>{z}</option>)}</select></div>
          <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={nudge} onChange={(e) => setNudge(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand-600" /><span><span className="font-medium">Weekly email nudge</span><br /><span className="text-slate-600">A short Monday reminder with this week’s tasks. Only sent if you are behind or have tasks due.</span></span></label>
          <Button type="submit" disabled={saving}>{saving ? 'Saving…' : 'Save'}</Button>
        </form>
      </CardContent></Card>

      <Card className="mt-6 max-w-xl border-red-200"><CardHeader><h2 className="text-lg font-semibold text-red-800">Delete my data</h2></CardHeader><CardContent className="space-y-4">
        <p className="text-sm text-slate-700">Permanently removes your CVs, roadmaps, progress and suggestions. This cannot be undone.</p>
        {confirm === 'data' ? <div className="flex flex-wrap gap-2"><Button variant="danger" onClick={() => doDelete('data')}>Yes, delete my data</Button><Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button></div> : <Button variant="outline" onClick={() => setConfirm('data')}>Delete my data</Button>}
        <hr />
        <p className="text-sm text-slate-700">Delete your account as well as everything above.</p>
        {confirm === 'account' ? <div className="flex flex-wrap gap-2"><Button variant="danger" onClick={() => doDelete('account')}>Yes, delete my account</Button><Button variant="outline" onClick={() => setConfirm(null)}>Cancel</Button></div> : <Button variant="outline" onClick={() => setConfirm('account')}>Delete my account</Button>}
      </CardContent></Card>
    </Page>
  );
}

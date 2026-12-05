'use client';
import { FileUp } from 'lucide-react';
import { useRouter } from 'next/navigation';
import { useState } from 'react';
import { Loading, Page } from '@/components/page-shell';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { Spinner } from '@/components/ui/spinner';
import { useAuth } from '@/lib/auth';
import { useRequireAuth } from '@/lib/use-guard';

const MAX = 5 * 1024 * 1024;
const OK_EXT = /\.(pdf|docx|txt|md)$/i;

export default function StartPage() {
  const ok = useRequireAuth();
  const { api } = useAuth();
  const router = useRouter();
  const [file, setFile] = useState<File | null>(null);
  const [text, setText] = useState('');
  const [consent, setConsent] = useState(false);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState<string | null>(null);

  if (!ok) return <Loading />;

  function pick(f: File | null) {
    setErr(null);
    if (!f) return setFile(null);
    if (!OK_EXT.test(f.name)) { setFile(null); return setErr('Please choose a PDF, DOCX or TXT file.'); }
    if (f.size > MAX) { setFile(null); return setErr('That file is over 5 MB. Please upload a smaller one.'); }
    setFile(f);
  }

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!file && text.trim().length < 50) return setErr('Upload a CV file, or paste at least a few lines of text.');
    if (!consent) return setErr('Please tick the box to confirm you agree to us processing your CV.');
    setBusy(true);
    setErr(null);
    try {
      const p = await api.createProfile(file ? { file } : { text: text.trim() });
      router.push(`/profile/${p.id}`);
    } catch (e2) {
      setErr(e2 instanceof Error ? e2.message : 'Upload failed.');
      setBusy(false);
    }
  }

  return (
    <Page>
      <Card className="mx-auto max-w-2xl">
        <CardHeader><h1 className="text-2xl font-semibold">Start with your CV</h1><p className="mt-1 text-sm text-slate-600">We strip your email, phone and links before analysis, and encrypt the text we keep. You can delete it any time in Settings.</p></CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-5" noValidate>
            <div>
              <label htmlFor="cv-file" className="flex cursor-pointer flex-col items-center gap-2 rounded-xl border-2 border-dashed border-slate-300 bg-slate-50 px-4 py-8 text-center hover:border-brand-400">
                <FileUp aria-hidden className="h-7 w-7 text-brand-600" />
                <span className="font-medium">{file ? file.name : 'Choose a PDF, DOCX or TXT file'}</span>
                <span className="text-sm text-slate-600">Up to 5 MB</span>
              </label>
              <input id="cv-file" type="file" accept=".pdf,.docx,.txt,.md" className="sr-only" onChange={(e) => pick(e.target.files?.[0] ?? null)} />
            </div>
            <div>
              <label htmlFor="cv-text" className="block text-sm font-medium">…or paste your CV text</label>
              <textarea id="cv-text" rows={8} value={text} disabled={!!file} onChange={(e) => setText(e.target.value)} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2 disabled:bg-slate-100" />
            </div>
            <label className="flex items-start gap-3 text-sm"><input type="checkbox" checked={consent} onChange={(e) => setConsent(e.target.checked)} className="mt-0.5 h-5 w-5 accent-brand-600" /><span>I agree to PathPilot analysing my CV to build my plan, as described in the <a href="/privacy" target="_blank" rel="noopener noreferrer" className="text-brand-700 underline">privacy page</a>. I can delete it at any time.</span></label>
            {err && <Alert tone="error">{err}</Alert>}
            <Button type="submit" size="lg" disabled={busy} className="w-full">{busy ? <><Spinner /> Reading your CV…</> : 'Analyse my CV'}</Button>
          </form>
        </CardContent>
      </Card>
    </Page>
  );
}

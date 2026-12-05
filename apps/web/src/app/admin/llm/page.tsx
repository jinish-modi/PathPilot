'use client';
import { ErrorBox, Loading, Page } from '@/components/page-shell';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';
import { useAsync } from '@/lib/use-async';
import { useRequireAuth } from '@/lib/use-guard';

const usd = (n: number) => `$${n.toFixed(n < 1 ? 4 : 2)}`;

export default function AdminLlm() {
  const ok = useRequireAuth();
  const { api } = useAuth();
  const s = useAsync(() => api.llmStats(7), [], ok);
  if (!ok || s.loading) return <Loading />;
  if (s.error) return <Page><ErrorBox message={/403|admin/i.test(s.error) ? 'This page is for administrators only.' : s.error} onRetry={s.reload} /></Page>;
  const d = s.data!;
  return (
    <Page>
      <h1 className="text-2xl font-bold">LLM usage (last {d.days} days)</h1>
      <div className="mt-4 grid gap-4 sm:grid-cols-3">
        <Card><CardContent className="pt-5"><p className="text-sm text-slate-600">Calls</p><p className="text-2xl font-bold">{d.totals.calls}</p><p className="text-sm text-slate-600">{d.totals.errors} errors</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-sm text-slate-600">Total cost</p><p className="text-2xl font-bold">{usd(d.totals.costUsd)}</p></CardContent></Card>
        <Card><CardContent className="pt-5"><p className="text-sm text-slate-600">Cost per roadmap</p><p className="text-2xl font-bold">{usd(d.costPerRoadmap.avgUsd)}</p><p className="text-sm text-slate-600">max {usd(d.costPerRoadmap.maxUsd)} · {d.costPerRoadmap.count} roadmaps</p></CardContent></Card>
      </div>
      <div className="mt-6 overflow-x-auto rounded-xl border border-slate-200 bg-white">
        <table className="w-full text-left text-sm">
          <caption className="sr-only">Usage by purpose</caption>
          <thead className="bg-slate-50 text-slate-600"><tr>{['Purpose', 'Calls', 'Errors', 'Cost', 'Avg ms', 'p95 ms', 'In tok', 'Out tok', 'Cache read'].map((h) => <th key={h} scope="col" className="px-3 py-2 font-medium">{h}</th>)}</tr></thead>
          <tbody>{d.byPurpose.map((r) => <tr key={r.purpose} className="border-t border-slate-100"><th scope="row" className="px-3 py-2 font-medium">{r.purpose}</th><td className="px-3 py-2">{r.calls}</td><td className="px-3 py-2">{r.errors}</td><td className="px-3 py-2">{usd(r.costUsd)}</td><td className="px-3 py-2">{Math.round(r.avgLatencyMs)}</td><td className="px-3 py-2">{Math.round(r.p95LatencyMs)}</td><td className="px-3 py-2">{r.inputTokens}</td><td className="px-3 py-2">{r.outputTokens}</td><td className="px-3 py-2">{r.cacheReadTokens}</td></tr>)}</tbody>
        </table>
      </div>
    </Page>
  );
}

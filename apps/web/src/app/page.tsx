'use client';
import { FileText, ListChecks, Target } from 'lucide-react';
import Link from 'next/link';
import { Page } from '@/components/page-shell';
import { buttonStyles } from '@/components/ui/button';
import { Card, CardContent } from '@/components/ui/card';
import { useAuth } from '@/lib/auth';

const steps = [
  { icon: FileText, title: '1. Upload your CV', body: 'PDF, Word or plain text. Personal details are stripped before anything is analysed.' },
  { icon: Target, title: '2. Pick a target role', body: 'Choose from curated roles or describe your own goal. See your skill gaps instantly.' },
  { icon: ListChecks, title: '3. Follow the plan', body: 'A week-by-week roadmap of free resources and one project per phase. Tick tasks, keep a streak, re-plan when life happens.' },
];

export default function Landing() {
  const { signedIn } = useAuth();
  return (
    <Page>
      <section className="py-10 text-center sm:py-16">
        <h1 className="mx-auto max-w-3xl text-4xl font-bold tracking-tight text-slate-900 sm:text-5xl">From where you are to the role you want, one week at a time.</h1>
        <p className="mx-auto mt-5 max-w-2xl text-lg text-slate-600">PathPilot reads your CV, finds the skills you are missing for your target role, and builds a realistic plan using free, vetted learning resources.</p>
        <div className="mt-8 flex flex-wrap justify-center gap-3">
          <Link href={signedIn ? '/start' : '/sign-in'} className={buttonStyles({ size: 'lg' })}>Build my roadmap</Link>
          <Link href="/privacy" className={buttonStyles({ size: 'lg', variant: 'outline' })}>How we handle your CV</Link>
        </div>
      </section>
      <ol className="grid gap-4 sm:grid-cols-3">
        {steps.map((s) => (
          <li key={s.title}>
            <Card className="h-full"><CardContent className="pt-5">
              <s.icon aria-hidden className="h-6 w-6 text-brand-600" />
              <h2 className="mt-3 font-semibold">{s.title}</h2>
              <p className="mt-1 text-sm text-slate-600">{s.body}</p>
            </CardContent></Card>
          </li>
        ))}
      </ol>
    </Page>
  );
}

'use client';
import { useRouter } from 'next/navigation';
import { useEffect, useState } from 'react';
import { Page } from '@/components/page-shell';
import { Alert } from '@/components/ui/alert';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader } from '@/components/ui/card';
import { ClerkSignIn, USE_CLERK, useAuth } from '@/lib/auth';

export default function SignInPage() {
  const { ready, signedIn, signInDev } = useAuth();
  const router = useRouter();
  const [email, setEmail] = useState('');
  const [err, setErr] = useState<string | null>(null);

  useEffect(() => { if (ready && signedIn) router.replace('/dashboard'); }, [ready, signedIn, router]);

  if (USE_CLERK) return <Page><div className="flex justify-center"><ClerkSignIn /></div></Page>;
  return (
    <Page>
      <Card className="mx-auto max-w-md">
        <CardHeader><h1 className="text-xl font-semibold">Sign in</h1></CardHeader>
        <CardContent>
          <Alert tone="warn" className="mb-4">Development sign-in: no password. Production deployments use Clerk.</Alert>
          <form onSubmit={(e) => { e.preventDefault(); setErr(signInDev(email)); }} noValidate>
            <label htmlFor="email" className="block text-sm font-medium">Email address</label>
            <input id="email" name="email" type="email" autoComplete="email" value={email} onChange={(e) => setEmail(e.target.value)} aria-invalid={!!err} aria-describedby={err ? 'email-err' : undefined} className="mt-1 w-full rounded-lg border border-slate-300 px-3 py-2" />
            {err && <p id="email-err" role="alert" className="mt-1 text-sm text-red-700">{err}</p>}
            <Button type="submit" className="mt-4 w-full">Continue</Button>
          </form>
        </CardContent>
      </Card>
    </Page>
  );
}

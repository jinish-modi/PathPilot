'use client';
import { Compass } from 'lucide-react';
import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useAuth } from '@/lib/auth';
import { Button, buttonStyles } from './ui/button';

export function SiteHeader() {
  const { ready, signedIn, signOut } = useAuth();
  const router = useRouter();
  return (
    <header className="border-b border-slate-200 bg-white">
      <nav aria-label="Main" className="mx-auto flex max-w-5xl items-center justify-between gap-3 px-4 py-3">
        <Link href={signedIn ? '/dashboard' : '/'} className="flex items-center gap-2 font-semibold text-slate-900">
          <Compass aria-hidden className="h-5 w-5 text-brand-600" /> PathPilot
        </Link>
        <div className="flex items-center gap-1 text-sm">
          <Link href="/resources" className={buttonStyles({ variant: 'ghost', size: 'sm' })}>Resources</Link>
          {ready && signedIn ? (
            <>
              <Link href="/dashboard" className={buttonStyles({ variant: 'ghost', size: 'sm' })}>Dashboard</Link>
              <Link href="/settings" className={buttonStyles({ variant: 'ghost', size: 'sm' })}>Settings</Link>
              <Button variant="outline" size="sm" onClick={async () => { await signOut(); router.push('/'); }}>Sign out</Button>
            </>
          ) : ready ? (
            <Link href="/sign-in" className={buttonStyles({ size: 'sm' })}>Sign in</Link>
          ) : null}
        </div>
      </nav>
    </header>
  );
}

export function SiteFooter() {
  return (
    <footer className="mt-16 border-t border-slate-200 py-6 text-center text-sm text-slate-600">
      <Link href="/privacy" className="underline underline-offset-2 hover:text-slate-900">Privacy</Link>
      <span aria-hidden> · </span>PathPilot is a free learning-plan tool. Plans are suggestions, not guarantees.
    </footer>
  );
}

'use client';
import { useRouter } from 'next/navigation';
import { useEffect } from 'react';
import { useAuth } from './auth';

/** Redirects to /sign-in when the visitor is signed out. Returns true once the page may render. */
export function useRequireAuth(): boolean {
  const { ready, signedIn } = useAuth();
  const router = useRouter();
  useEffect(() => {
    if (ready && !signedIn) router.replace('/sign-in');
  }, [ready, signedIn, router]);
  return ready && signedIn;
}

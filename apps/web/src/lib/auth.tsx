'use client';
import { ClerkProvider, SignIn, useAuth as useClerkAuth, useUser } from '@clerk/nextjs';
import { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { createApi, type Api } from './api';

export const CLERK_KEY = process.env.NEXT_PUBLIC_CLERK_PUBLISHABLE_KEY ?? '';
export const USE_CLERK = CLERK_KEY.length > 0;
const DEV_KEY = 'pathpilot.devUser';
const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

interface AuthState {
  ready: boolean;
  signedIn: boolean;
  email: string | null;
  signInDev: (email: string) => string | null; // returns an error message, or null on success
  signOut: () => Promise<void>;
  api: Api;
}
const Ctx = createContext<AuthState | null>(null);

export function useAuth(): AuthState {
  const v = useContext(Ctx);
  if (!v) throw new Error('useAuth must be used inside <AuthProvider>');
  return v;
}

function DevProvider({ children }: { children: ReactNode }) {
  const [email, setEmail] = useState<string | null>(null);
  const [ready, setReady] = useState(false);
  const ref = useRef<string | null>(null);

  useEffect(() => {
    const saved = window.localStorage.getItem(DEV_KEY);
    ref.current = saved;
    setEmail(saved);
    setReady(true);
  }, []);

  const api = useMemo(() => createApi(async (): Promise<Record<string, string>> => (ref.current ? { 'x-dev-user': ref.current } : {})), []);
  const signInDev = useCallback((raw: string) => {
    const e = raw.trim().toLowerCase();
    if (!EMAIL_RE.test(e)) return 'Enter a valid email address.';
    window.localStorage.setItem(DEV_KEY, e);
    ref.current = e;
    setEmail(e);
    return null;
  }, []);
  const signOut = useCallback(async () => {
    window.localStorage.removeItem(DEV_KEY);
    ref.current = null;
    setEmail(null);
  }, []);

  const value = useMemo(() => ({ ready, signedIn: !!email, email, signInDev, signOut, api }), [ready, email, signInDev, signOut, api]);
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

function ClerkBridge({ children }: { children: ReactNode }) {
  const { isLoaded, isSignedIn, getToken, signOut } = useClerkAuth();
  const { user } = useUser();
  const tokenRef = useRef(getToken);
  tokenRef.current = getToken;
  const api = useMemo(
    () => createApi(async (): Promise<Record<string, string>> => {
      const t = await tokenRef.current();
      return t ? { authorization: `Bearer ${t}` } : {};
    }),
    [],
  );
  const value = useMemo<AuthState>(
    () => ({
      ready: isLoaded,
      signedIn: !!isSignedIn,
      email: user?.primaryEmailAddress?.emailAddress ?? null,
      signInDev: () => 'Dev sign-in is disabled.',
      signOut: async () => { await signOut(); },
      api,
    }),
    [isLoaded, isSignedIn, user, signOut, api],
  );
  return <Ctx.Provider value={value}>{children}</Ctx.Provider>;
}

export function AuthProvider({ children }: { children: ReactNode }) {
  if (USE_CLERK) {
    return (
      <ClerkProvider publishableKey={CLERK_KEY}>
        <ClerkBridge>{children}</ClerkBridge>
      </ClerkProvider>
    );
  }
  return <DevProvider>{children}</DevProvider>;
}

export function ClerkSignIn() {
  return <SignIn routing="hash" fallbackRedirectUrl="/dashboard" />;
}

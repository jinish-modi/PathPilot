'use client';
import type { ReactNode } from 'react';
import { AuthProvider } from '@/lib/auth';
import { SiteFooter, SiteHeader } from '@/components/site-header';

export function Providers({ children }: { children: ReactNode }) {
  return (
    <AuthProvider>
      <a href="#main" className="sr-only focus:not-sr-only focus:absolute focus:left-2 focus:top-2 focus:z-50 focus:rounded focus:bg-white focus:px-3 focus:py-2">Skip to content</a>
      <SiteHeader />
      <main id="main">{children}</main>
      <SiteFooter />
    </AuthProvider>
  );
}

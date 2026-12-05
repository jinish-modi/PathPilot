'use client';
import { Page } from '@/components/page-shell';
import { Button } from '@/components/ui/button';

export default function GlobalError({ reset }: { error: Error; reset: () => void }) {
  return (
    <Page>
      <div className="py-16 text-center" role="alert">
        <h1 className="text-2xl font-bold">Something went wrong</h1>
        <p className="mt-2 text-slate-600">An unexpected error occurred. Your data is safe.</p>
        <Button className="mt-6" onClick={reset}>Try again</Button>
      </div>
    </Page>
  );
}

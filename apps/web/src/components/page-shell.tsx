import type { ReactNode } from 'react';
import { Spinner } from './ui/spinner';
import { Alert } from './ui/alert';
import { Button } from './ui/button';

export const Page = ({ children }: { children: ReactNode }) => <div className="mx-auto w-full max-w-5xl px-4 py-8">{children}</div>;
export const Loading = ({ label = 'Loading' }: { label?: string }) => (
  <div role="status" className="flex items-center justify-center gap-2 py-16 text-slate-600"><Spinner className="h-5 w-5" /> {label}…</div>
);
export const ErrorBox = ({ message, onRetry }: { message: string; onRetry?: () => void }) => (
  <Alert tone="error" className="flex flex-wrap items-center justify-between gap-3">
    <span>{message}</span>
    {onRetry && <Button size="sm" variant="outline" onClick={onRetry}>Try again</Button>}
  </Alert>
);

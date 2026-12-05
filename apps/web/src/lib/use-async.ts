'use client';
import { useCallback, useEffect, useRef, useState } from 'react';

export interface AsyncState<T> { data: T | null; error: string | null; loading: boolean; reload: () => void; setData: (d: T | null | ((p: T | null) => T | null)) => void }

/** Runs `fn` on mount and whenever `deps` change; ignores results of stale runs. */
export function useAsync<T>(fn: () => Promise<T>, deps: unknown[], enabled = true): AsyncState<T> {
  const [data, setData] = useState<T | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(enabled);
  const [tick, setTick] = useState(0);
  const fnRef = useRef(fn);
  fnRef.current = fn;
  const seq = useRef(0);

  useEffect(() => {
    if (!enabled) return;
    const id = ++seq.current;
    setLoading(true);
    setError(null);
    fnRef.current().then(
      (d) => { if (id === seq.current) { setData(d); setLoading(false); } },
      (e: unknown) => { if (id === seq.current) { setError(e instanceof Error ? e.message : 'Something went wrong.'); setLoading(false); } },
    );
    return () => { seq.current++; };
  }, [...deps, tick, enabled]);

  const reload = useCallback(() => setTick((t) => t + 1), []);
  // `enabled` may flip true after mount; until the first result arrives we are loading, not empty.
  const pending = enabled && data === null && error === null;
  return { data, error, loading: loading || pending, reload, setData };
}

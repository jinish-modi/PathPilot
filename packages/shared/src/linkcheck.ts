export interface LinkResult {
  ok: boolean;
  status?: number;
  error?: string;
}

/**
 * HEAD first, then GET when the host rejects HEAD. A link is "ok" for 2xx/3xx.
 * 401/403/429 are treated as ok: the page exists, the host just blocks bots (avoids false removals).
 */
export async function checkUrl(url: string, opts: { timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<LinkResult> {
  const f = opts.fetchImpl ?? fetch;
  const timeoutMs = opts.timeoutMs ?? 12_000;
  const attempt = async (method: 'HEAD' | 'GET'): Promise<LinkResult> => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), timeoutMs);
    try {
      const res = await f(url, {
        method,
        redirect: 'follow',
        signal: ctrl.signal,
        headers: { 'user-agent': 'PathPilotLinkChecker/1.0 (+https://pathpilot.dev)', accept: 'text/html,*/*' },
      });
      if (method === 'GET') void res.body?.cancel().catch(() => undefined);
      return { ok: isOkStatus(res.status), status: res.status };
    } catch (e) {
      return { ok: false, error: (e as Error).name === 'AbortError' ? 'timeout' : (e as Error).message };
    } finally {
      clearTimeout(timer);
    }
  };
  const head = await attempt('HEAD');
  if (head.ok) return head;
  return attempt('GET');
}

export function isOkStatus(status: number): boolean {
  return (status >= 200 && status < 400) || status === 401 || status === 403 || status === 429;
}

/** Retry once after a short pause so a transient blip doesn't drop a good resource from retrieval. */
export async function checkUrlWithRetry(url: string, opts: { retries?: number; delayMs?: number; timeoutMs?: number; fetchImpl?: typeof fetch } = {}): Promise<LinkResult> {
  let last = await checkUrl(url, opts);
  for (let i = 0; i < (opts.retries ?? 1) && !last.ok; i++) {
    await new Promise((r) => setTimeout(r, opts.delayMs ?? 2000));
    last = await checkUrl(url, opts);
  }
  return last;
}

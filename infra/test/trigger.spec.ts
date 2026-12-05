type Handler = (e: unknown, c: unknown, deps?: { fetch?: (u: string, i: RequestInit) => Promise<Response>; readSecret?: (n?: string) => Promise<string | undefined> }) => Promise<{ status: number }>;
const load = async (): Promise<Handler> => require('../lambdas/trigger/index.js').handler;

describe('trigger lambda', () => {
  beforeEach(() => { process.env.API_URL = 'https://api.test/api/v1/'; process.env.TARGET_PATH = '/internal/nudges/run'; process.env.CRON_SECRET = 's3cret'; delete process.env.CRON_SECRET_PARAM; });

  it('POSTs the secret to the target path', async () => {
    const calls: { url: string; init: RequestInit }[] = [];
    const h = await load();
    const r = await h({}, {}, { fetch: async (url, init) => { calls.push({ url, init }); return new Response('{"sent":1}', { status: 200 }); } });
    expect(r.status).toBe(200);
    expect(calls[0].url).toBe('https://api.test/api/v1/internal/nudges/run');
    expect(calls[0].init.method).toBe('POST');
    expect((calls[0].init.headers as Record<string, string>)['x-cron-secret']).toBe('s3cret');
  });
  it('fails loudly on non-2xx so the scheduler retries', async () => {
    const h = await load();
    await expect(h({}, {}, { fetch: async () => new Response('nope', { status: 403 }) })).rejects.toThrow(/403/);
  });
  it('refuses to run unconfigured', async () => {
    delete process.env.CRON_SECRET;
    const h = await load();
    await expect(h({}, {})).rejects.toThrow(/must be set/);
  });
  it('reads the secret from SSM when it is not in the environment', async () => {
    delete process.env.CRON_SECRET;
    process.env.CRON_SECRET_PARAM = '/pathpilot/cron-secret';
    let seen = '';
    const h = await load();
    await h({}, {}, { readSecret: async () => 'from-ssm', fetch: async (_u, i) => { seen = (i.headers as Record<string, string>)['x-cron-secret']; return new Response('{}'); } });
    expect(seen).toBe('from-ssm');
  });
});

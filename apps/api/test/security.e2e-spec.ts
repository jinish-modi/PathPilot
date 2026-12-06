import request from 'supertest';
import { makeApp, TestApp } from './helpers';

describe('security (e2e)', () => {
  let t: TestApp;
  afterEach(async () => { await t?.close(); });

  it('rate limits per IP with standard headers, then recovers semantics via Retry-After', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '5', RATE_LIMIT_USER_PER_MIN: '1000' });
    const codes: number[] = [];
    let last!: request.Response;
    for (let i = 0; i < 7; i++) { last = await t.http.get('/api/v1/roles'); codes.push(last.status); }
    expect(codes).toEqual([200, 200, 200, 200, 200, 429, 429]);
    expect(last.headers['retry-after']).toBeDefined();
    expect(last.headers['ratelimit-remaining']).toBe('0');
    expect(last.body.message).toMatch(/too many/i);
  });

  it('exempts health checks from throttling', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '2' });
    for (let i = 0; i < 6; i++) expect((await t.http.get('/api/v1/health')).status).toBe(200);
  });

  it('applies a stricter limit to expensive routes', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '1000', RATE_LIMIT_USER_PER_MIN: '1000' });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await t.as('a@test.dev').post('/profiles').send({ text: 'too short' })).status);
    expect(codes.filter((c) => c === 429).length).toBe(2); // 10 per minute
    expect(codes.slice(0, 10).every((c) => c === 400 || c === 422)).toBe(true);
  });

  it('limits each user separately from other users on the same IP rules', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '1000', RATE_LIMIT_USER_PER_MIN: '3' });
    const a: number[] = [];
    for (let i = 0; i < 5; i++) a.push((await t.as('a@test.dev').get('/me')).status);
    expect(a).toEqual([200, 200, 200, 429, 429]);
    expect((await t.as('b@test.dev').get('/me')).status).toBe(200);
  });

  it('locks out a client that keeps failing authentication', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', AUTH_FAIL_MAX: '3', RATE_LIMIT_IP_PER_MIN: '1000' });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await t.http.get('/api/v1/me').set('x-dev-user', 'nope')).status);
    expect(codes).toEqual([401, 401, 401, 429, 429]);
    // even a valid identity is refused from that IP until the window passes
    expect((await t.as('good@test.dev').get('/me')).status).toBe(429);
  });

  it('throttles guessing of the cron secret', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '1000' });
    const codes: number[] = [];
    for (let i = 0; i < 12; i++) codes.push((await t.http.post('/api/v1/internal/links/check').set('x-cron-secret', `guess${i}`)).status);
    expect(codes.slice(0, 10).every((c) => c === 403)).toBe(true);
    expect(codes.slice(10)).toEqual([429, 429]);
  });

  it('does not trust X-Forwarded-For unless a proxy is configured (no limit bypass by spoofing)', async () => {
    t = await makeApp({ RATE_LIMIT_ENABLED: 'true', RATE_LIMIT_IP_PER_MIN: '3' });
    const codes: number[] = [];
    for (let i = 0; i < 5; i++) codes.push((await t.http.get('/api/v1/roles').set('X-Forwarded-For', `10.0.0.${i}`)).status);
    expect(codes).toEqual([200, 200, 200, 429, 429]);
  });

  it('sends hardened headers and a safe request id, and hides the framework', async () => {
    t = await makeApp();
    const r = await t.http.get('/api/v1/roles').set('X-Request-Id', 'bad id with spaces');
    expect(r.headers['x-powered-by']).toBeUndefined();
    expect(r.headers['content-security-policy']).toContain("default-src 'none'");
    expect(r.headers['x-content-type-options']).toBe('nosniff');
    expect(r.headers['x-request-id']).toMatch(/^[0-9a-f-]{36}$/);
    const ok = await t.http.get('/api/v1/roles').set('X-Request-Id', 'abc-12345');
    expect(ok.headers['x-request-id']).toBe('abc-12345');
  });

  it('only allows configured CORS origins', async () => {
    t = await makeApp({ CORS_ORIGIN: 'https://app.example.com' });
    const good = await t.http.options('/api/v1/roles').set('Origin', 'https://app.example.com').set('Access-Control-Request-Method', 'GET');
    expect(good.headers['access-control-allow-origin']).toBe('https://app.example.com');
    const bad = await t.http.options('/api/v1/roles').set('Origin', 'https://evil.example').set('Access-Control-Request-Method', 'GET');
    expect(bad.headers['access-control-allow-origin']).toBeUndefined();
  });

  it('rejects unauthenticated and malformed requests cleanly', async () => {
    t = await makeApp();
    expect((await t.http.get('/api/v1/me')).status).toBe(401);
    expect((await t.http.get('/api/v1/roadmaps/not-a-uuid').set('x-dev-user', 'a@test.dev')).status).toBe(400);
    const big = await t.as('a@test.dev').post('/roadmaps').send({ pad: 'x'.repeat(300_000) });
    expect(big.status).toBe(413);
    const bad = await t.as('a@test.dev').post('/roadmaps').set('Content-Type', 'application/json').send('{"a":');
    expect(bad.status).toBe(400);
  });
});

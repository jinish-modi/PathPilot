import { ApiError, createApi, errorMessage } from './api';

describe('errorMessage', () => {
  it('prefers validation issues, then message, then status text', () => {
    expect(errorMessage(400, { issues: [{ path: 'hoursPerWeek', message: 'Too small' }] })).toBe('hoursPerWeek: Too small');
    expect(errorMessage(429, { message: 'You can generate 5 roadmaps a day.' })).toBe('You can generate 5 roadmaps a day.');
    expect(errorMessage(400, { message: ['a', 'b'] })).toBe('a; b');
    expect(errorMessage(401, null)).toMatch(/sign in/i);
    expect(errorMessage(503, null)).toMatch(/our side/);
    expect(errorMessage(418, null)).toBe('Request failed (418).');
  });
});

describe('createApi', () => {
  const realFetch = global.fetch;
  afterEach(() => { global.fetch = realFetch; });
  const mock = (status: number, body: unknown) => { const calls: any[] = []; global.fetch = (async (url: string, init: any) => { calls.push({ url, init }); return { ok: status < 400, status, text: async () => (body === undefined ? '' : JSON.stringify(body)) } as Response; }) as any; return calls; };

  it('sends auth headers and JSON, parses the response', async () => {
    const calls = mock(200, { id: 'p1' });
    const api = createApi(async () => ({ 'x-dev-user': 'a@b.dev' }));
    expect(await api.patchProfile('p1', { skills: [] })).toEqual({ id: 'p1' });
    expect(calls[0].init.headers).toMatchObject({ 'x-dev-user': 'a@b.dev', 'content-type': 'application/json' });
    expect(calls[0].url).toMatch(/\/profiles\/p1$/);
  });
  it('uses multipart for files and no content-type header (the browser sets the boundary)', async () => {
    const calls = mock(201, { id: 'p' });
    await createApi(async () => ({})).createProfile({ file: new File(['hi'], 'cv.txt') });
    expect(calls[0].init.body).toBeInstanceOf(FormData);
    expect(calls[0].init.headers['content-type']).toBeUndefined();
  });
  it('turns failures into ApiError with the server message', async () => {
    mock(429, { message: 'Try again tomorrow' });
    await expect(createApi(async () => ({})).createRoadmap({ profileId: 'x', roleSlug: 'r', hoursPerWeek: 10 })).rejects.toMatchObject({ status: 429, message: 'Try again tomorrow' });
  });
  it('handles empty and non-JSON bodies, and network failures', async () => {
    global.fetch = (async () => ({ ok: false, status: 502, text: async () => '<html>Bad gateway</html>' })) as any;
    await expect(createApi(async () => ({})).me()).rejects.toMatchObject({ status: 502 });
    global.fetch = (async () => { throw new TypeError('fetch failed'); }) as any;
    const err = await createApi(async () => ({})).me().catch((e) => e);
    expect(err).toBeInstanceOf(ApiError);
    expect(err.status).toBe(0);
    expect(err.message).toMatch(/Can't reach/);
  });
  it('survives a failing header provider', async () => {
    mock(200, { ok: 1 });
    await expect(createApi(async () => { throw new Error('no token'); }).me()).resolves.toEqual({ ok: 1 });
  });
});

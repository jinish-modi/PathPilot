import { CV_BACKEND, TestApp, generate, makeApp, uploadProfile, waitFor } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.close(); });

async function ready(email: string, role = 'ai-engineer', hours = 10) {
  const p = await uploadProfile(t, email);
  const rm = await generate(t, email, { profileId: p.id, roleSlug: role, hoursPerWeek: hours });
  return { p, rm };
}
const allTasks = (rm: any) => rm.phases.flatMap((p: any) => p.tasks) as any[];

describe('ticking tasks', () => {
  it('marks done/undone idempotently, tracks progress and streak, records one event per change', async () => {
    const email = 'tick@test.dev';
    const { rm } = await ready(email);
    const [a, b] = allTasks(rm);
    const r1 = await t.as(email).patch(`/tasks/${a.id}`).send({ done: true });
    expect(r1.status).toBe(200);
    expect(r1.body).toMatchObject({ done: true, streak: 1, roadmapId: rm.id });
    expect(r1.body.progress.done).toBe(1);
    const again = await t.as(email).patch(`/tasks/${a.id}`).send({ done: true });
    expect(again.body.doneAt).toBe(r1.body.doneAt); // unchanged
    await t.as(email).patch(`/tasks/${b.id}`).send({ done: true });
    const prog = await t.as(email).get('/me/progress');
    expect(prog.body).toMatchObject({ roadmapId: rm.id, done: 2, streak: 1, currentWeek: 1, weeksBehind: 0 });
    expect(prog.body.percent).toBe(Math.round((2 / prog.body.total) * 100));
    expect(prog.body.thisWeek.every((x: any) => typeof x.title === 'string')).toBe(true);
    const undone = await t.as(email).patch(`/tasks/${a.id}`).send({ done: false });
    expect(undone.body).toMatchObject({ done: false, doneAt: null });
    expect(undone.body.progress.done).toBe(1);
    const events = await t.prisma.progressEvent.findMany({ where: { user: { email } }, orderBy: { createdAt: 'asc' } });
    expect(events.map((e) => e.type)).toEqual(['task_done', 'task_done', 'task_undone']);
    expect((await t.as(email).patch(`/tasks/${a.id}`).send({ done: false })).status).toBe(200);
    expect(await t.prisma.progressEvent.count({ where: { user: { email } } })).toBe(3);
  });
  it('validates and protects tasks', async () => {
    const { rm } = await ready('own@test.dev');
    const id = allTasks(rm)[0].id;
    expect((await t.as('thief@test.dev').patch(`/tasks/${id}`).send({ done: true })).status).toBe(404);
    expect((await t.as('own@test.dev').patch(`/tasks/${id}`).send({ done: 'yes' })).status).toBe(400);
    expect((await t.as('own@test.dev').patch(`/tasks/${id}`).send({})).status).toBe(400);
    expect((await t.as('own@test.dev').patch('/tasks/not-a-uuid').send({ done: true })).status).toBe(400);
    expect((await t.as('own@test.dev').patch('/tasks/00000000-0000-4000-8000-000000000000').send({ done: true })).status).toBe(404);
    expect(await t.prisma.task.count({ where: { id, doneAt: { not: null } } })).toBe(0);
  });
  it('progress for a user with nothing is empty, not an error', async () => {
    const r = await t.as('new@test.dev').get('/me/progress');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ roadmapId: null, percent: 0, streak: 0, thisWeek: [] });
  });
  it('a streak counts consecutive days and survives a missed "today"', async () => {
    const email = 'streak@test.dev';
    const { rm } = await ready(email);
    const tasks = allTasks(rm).slice(0, 4);
    const day = (n: number) => new Date(Date.now() - n * 86_400_000);
    await t.prisma.task.update({ where: { id: tasks[0].id }, data: { doneAt: day(1) } });
    await t.prisma.task.update({ where: { id: tasks[1].id }, data: { doneAt: day(2) } });
    await t.prisma.task.update({ where: { id: tasks[2].id }, data: { doneAt: day(4) } }); // gap on day 3
    expect((await t.as(email).get('/me/progress')).body.streak).toBe(2);
  });
  it('"1 week behind" appears when a past week has unfinished tasks', async () => {
    const email = 'behind@test.dev';
    const { rm } = await ready(email);
    await t.prisma.roadmap.update({ where: { id: rm.id }, data: { startDate: new Date(Date.now() - 15 * 86_400_000) } }); // 2 full weeks elapsed, nothing done
    const v = (await t.as(email).get(`/roadmaps/${rm.id}`)).body;
    expect(v.currentWeek).toBe(3);
    expect(v.weeksBehind).toBe(2);
    // finish week 1 -> only week 2 is behind
    for (const x of allTasks(v).filter((x) => x.week === 1)) await t.as(email).patch(`/tasks/${x.id}`).send({ done: true });
    expect((await t.as(email).get(`/roadmaps/${rm.id}`)).body.weeksBehind).toBe(1);
    expect((await t.as(email).get('/me/progress')).body.weeksBehind).toBe(1);
  });
});

describe('re-plan', () => {
  it('keeps finished tasks, rebuilds the rest from this week, bumps the version', async () => {
    const email = 'replan@test.dev';
    const { rm } = await ready(email);
    const tasks = allTasks(rm);
    const finished = tasks.filter((x) => x.week <= 2);
    for (const x of finished) await t.as(email).patch(`/tasks/${x.id}`).send({ done: true });
    await t.prisma.roadmap.update({ where: { id: rm.id }, data: { startDate: new Date(Date.now() - 22 * 86_400_000) } }); // week 4 now
    const res = await t.as(email).post(`/roadmaps/${rm.id}/replan`);
    expect(res.status).toBe(202);
    const dupe = await t.as(email).post(`/roadmaps/${rm.id}/replan`); // double click
    expect(dupe.body.duplicate).toBe(true);
    const v: any = await waitFor(async () => { const r = (await t.as(email).get(`/roadmaps/${rm.id}`)).body; return r.status === 'ready' && r.version === 2 ? r : undefined; });
    const after = allTasks(v);
    expect(v.error).toBeNull();
    for (const f of finished) expect(after.find((x) => x.id === f.id)?.done).toBe(true); // finished work survives, same ids
    const unfinishedOld = tasks.filter((x) => x.week > 2).map((x) => x.id);
    expect(after.filter((x) => unfinishedOld.includes(x.id))).toHaveLength(0); // old unfinished tasks are replaced
    const fresh = after.filter((x) => !tasks.some((o) => o.id === x.id));
    expect(fresh.length).toBeGreaterThan(0);
    expect(Math.min(...fresh.map((x) => x.week))).toBe(4); // restarts from the current week
    expect(v.totalWeeks).toBeGreaterThanOrEqual(Math.max(...fresh.map((x) => x.week)));
    expect(Math.max(...fresh.map((x) => x.week))).toBe(v.totalWeeks);
    expect(v.readiness).toBeGreaterThanOrEqual(rm.readiness);
    expect(await t.prisma.progressEvent.count({ where: { user: { email }, type: 'replan' } })).toBe(1);
    const byWeek = new Map<number, number>();
    for (const x of fresh) byWeek.set(x.week, (byWeek.get(x.week) ?? 0) + x.estHours);
    for (const h of byWeek.values()) expect(h).toBeLessThanOrEqual(11 + 1e-9);
  });
  it('is refused while generating and for roadmaps that failed', async () => {
    const email = 'replan2@test.dev';
    const p = await uploadProfile(t, email);
    const created = await t.as(email).post('/roadmaps').send({ profileId: p.id, roleSlug: 'ai-engineer', hoursPerWeek: 10 });
    await waitFor(async () => (await t.prisma.roadmap.findUnique({ where: { id: created.body.id } }))?.status === 'ready');
    await t.prisma.roadmap.update({ where: { id: created.body.id }, data: { status: 'failed' } });
    expect((await t.as(email).post(`/roadmaps/${created.body.id}/replan`)).status).toBe(409);
  });
});

describe('privacy controls', () => {
  it('"delete my data" removes profiles, roadmaps and progress but keeps the account', async () => {
    const email = 'del@test.dev';
    const { rm } = await ready(email);
    await t.as(email).patch(`/tasks/${allTasks(rm)[0].id}`).send({ done: true });
    const r = await t.as(email).del('/me/data');
    expect(r.body.deleted).toMatchObject({ profiles: 1, roadmaps: 1 });
    expect(await t.prisma.profile.count({ where: { user: { email } } })).toBe(0);
    expect(await t.prisma.task.count({ where: { phase: { roadmapId: rm.id } } })).toBe(0);
    expect(await t.prisma.progressEvent.count({ where: { user: { email } } })).toBe(0);
    expect(await t.prisma.user.count({ where: { email } })).toBe(1);
    expect((await t.as(email).get(`/roadmaps/${rm.id}`)).status).toBe(404);
  });
  it('deleting the account cascades to everything', async () => {
    const email = 'bye@test.dev';
    await ready(email);
    await t.as(email).post('/resources/suggest').send({ title: 'Some good guide', url: 'https://example.org/guide' });
    expect((await t.as(email).del('/me')).status).toBe(200);
    expect(await t.prisma.user.count({ where: { email } })).toBe(0);
    for (const table of ['profiles', 'roadmaps', 'resource_suggestions', 'progress_events']) {
      const [{ n }] = await t.prisma.$queryRawUnsafe<{ n: bigint }[]>(`SELECT count(*) AS n FROM ${table} WHERE user_id NOT IN (SELECT id FROM users)`);
      expect(Number(n)).toBe(0);
    }
  });
  it('the stored CV never contains contact details, and decrypts only with the key', async () => {
    const { p } = await ready('enc@test.dev');
    const row = await t.prisma.profile.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.cvText).not.toMatch(/priya|example\.com|98765/i);
    const text = await t.app.get((await import('../src/profiles/profiles.service')).ProfilesService).cvText(row.userId, p.id);
    expect(text).toContain('Senior Backend Developer');
    expect(text).toContain('[email]');
    expect(text).not.toContain('priya.sharma@example.com');
    expect(CV_BACKEND).toContain('priya.sharma@example.com');
  });
  it('profile and user settings', async () => {
    const e = t.as('settings@test.dev');
    expect((await e.get('/me')).body).toMatchObject({ email: 'settings@test.dev', nudgeOptIn: true, timezone: 'UTC' });
    expect((await e.patch('/me').send({ timezone: 'Asia/Kolkata', nudgeOptIn: false, name: ' Sam ' })).body).toMatchObject({ timezone: 'Asia/Kolkata', nudgeOptIn: false, name: 'Sam' });
    expect((await e.patch('/me').send({ timezone: 'Mars/Olympus' })).status).toBe(400);
    expect((await e.patch('/me').send({ nudgeOptIn: 'maybe' })).status).toBe(400);
  });
});

describe('resources: suggestions and dead links', () => {
  it('stores a moderated suggestion, rejects bad URLs, limits to 10 a day, notes existing resources', async () => {
    const e = t.as('sug@test.dev');
    const ok = await e.post('/resources/suggest').send({ title: 'Great Rust book', url: 'https://doc.rust-lang.org/book/', skill: 'python' });
    expect(ok.body.status).toBe('pending');
    expect((await e.post('/resources/suggest').send({ title: 'x', url: 'not a url' })).status).toBe(400);
    const existing = await t.prisma.resource.findFirstOrThrow();
    expect((await e.post('/resources/suggest').send({ title: 'Already there', url: existing.url })).body.status).toBe('exists');
    for (let i = 0; i < 8; i++) await e.post('/resources/suggest').send({ title: `Guide ${i}`, url: `https://example.org/${i}` });
    expect((await e.post('/resources/suggest').send({ title: 'One too many', url: 'https://example.org/z' })).status).toBe(429);
  });
  it('a dead link is dropped from retrieval and from cached plans', async () => {
    const email = 'dead@test.dev';
    const { p, rm } = await ready(email, 'cloud-devops-engineer');
    const used = allTasks(rm).filter((x) => x.resource).map((x) => x.resource.id);
    expect(used.length).toBeGreaterThan(3);
    await t.prisma.resource.updateMany({ where: { id: { in: used } }, data: { linkOk: false } });
    // same input -> would be a cache hit, but the dead resources must be nulled out of it
    const again = await generate(t, email, { profileId: p.id, roleSlug: 'cloud-devops-engineer', hoursPerWeek: 10 });
    expect(again.cacheHit).toBe(true);
    for (const x of allTasks(again)) expect(used).not.toContain(x.resource?.id);
    // a fresh (uncached) plan can't pick them either
    const other = await generate(t, email, { profileId: p.id, roleSlug: 'cloud-devops-engineer', hoursPerWeek: 7 });
    expect(other.cacheHit).toBe(false);
    for (const x of allTasks(other)) expect(used).not.toContain(x.resource?.id);
    expect((await t.http.get('/api/v1/resources?limit=100')).body.some((r: any) => used.includes(r.id))).toBe(false);
  });
  it('the link checker flips link_ok both ways using the shared checker', async () => {
    const { LinkCheckService } = await import('../src/resources/link-check.service');
    const svc = t.app.get(LinkCheckService);
    const target = (await t.prisma.resource.findMany({ take: 3, orderBy: { url: 'asc' } }));
    const res = await svc.run({ check: async (url: string) => ({ ok: url !== target[0].url }) });
    expect(res.broken).toContain(target[0].url);
    expect((await t.prisma.resource.findUniqueOrThrow({ where: { id: target[0].id } })).linkOk).toBe(false);
    expect((await t.prisma.resource.findUniqueOrThrow({ where: { id: target[1].id } })).lastCheckedAt).not.toBeNull();
    await svc.run({ check: async () => ({ ok: true }) });
    expect((await t.prisma.resource.findUniqueOrThrow({ where: { id: target[0].id } })).linkOk).toBe(true); // recovered links come back
  });
});

describe('weekly nudges and admin stats', () => {
  it('emails opted-in users with an open plan once a week and respects opt-out', async () => {
    const { EmailService } = await import('../src/notifications/email.service');
    const email = t.app.get(EmailService);
    email.sent.length = 0;
    await ready('nudge@test.dev');
    await ready('quiet@test.dev');
    await t.as('quiet@test.dev').patch('/me').send({ nudgeOptIn: false });
    const denied = await t.http.post('/api/v1/internal/nudges/run');
    expect(denied.status).toBe(403);
    expect((await t.http.post('/api/v1/internal/nudges/run').set('x-cron-secret', 'wrong')).status).toBe(403);
    const r = await t.http.post('/api/v1/internal/nudges/run').set('x-cron-secret', 'cron-secret');
    expect(r.body.failed).toBe(0);
    const to = email.sent.map((m) => m.to);
    expect(to).toContain('nudge@test.dev');
    expect(to).not.toContain('quiet@test.dev');
    const mail = email.sent.find((m) => m.to === 'nudge@test.dev')!;
    expect(mail.subject).toMatch(/Your week 1 plan/);
    expect(mail.text).toMatch(/http:\/\/localhost:3000\/roadmap\//);
    expect(mail.html).toContain('<ul>');
    const second = await t.http.post('/api/v1/internal/nudges/run').set('x-cron-secret', 'cron-secret');
    expect(second.body.sent).toBe(0); // not twice in one week
  });
  it('keeps the link-check trigger behind the cron secret', async () => {
    expect((await t.http.post('/api/v1/internal/links/check')).status).toBe(403);
    expect((await t.http.post('/api/v1/internal/links/check').set('x-cron-secret', 'nope')).status).toBe(403);
  });
  it('shows cost per roadmap and per purpose to admins', async () => {
    const r = await t.as('admin@test.dev').get('/admin/llm-stats?days=1');
    expect(r.body.totals.calls).toBeGreaterThan(5);
    expect(r.body.costPerRoadmap.count).toBeGreaterThan(0);
    expect(r.body.costPerRoadmap.avgUsd).toBeLessThan(0.1); // launch bar: under $0.10 a roadmap
    expect(r.body.byPurpose.map((x: any) => x.purpose)).toEqual(expect.arrayContaining(['parse_cv', 'plan_roadmap']));
    expect((await t.as('admin@test.dev').get('/admin/llm-stats?days=0')).status).toBe(400);
  });
});

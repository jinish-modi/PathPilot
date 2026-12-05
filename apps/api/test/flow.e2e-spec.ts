import { Roadmap, validateRoadmapSemantics } from '@pathpilot/shared';
import http from 'node:http';
import { CV_BACKEND, CV_FRESHER, TestApp, generate, makeApp, uploadProfile, waitFor } from './helpers';

let t: TestApp;
beforeAll(async () => { t = await makeApp(); });
afterAll(async () => { await t.close(); });

describe('public + auth', () => {
  it('health is up and public', async () => {
    const r = await t.http.get('/api/v1/health');
    expect(r.status).toBe(200);
    expect(r.body).toMatchObject({ status: 'ok', db: true, redis: true });
  });
  it('roles and skills are public; resources browse works and hides dead links', async () => {
    const roles = await t.http.get('/api/v1/roles');
    expect(roles.body).toHaveLength(6);
    expect(roles.body[0].skills.length).toBeGreaterThan(5);
    expect((await t.http.get('/api/v1/skills')).body.length).toBeGreaterThanOrEqual(60);
    const list = await t.http.get('/api/v1/resources?skill=kubernetes&level=1');
    expect(list.status).toBe(200);
    expect(list.body.length).toBeGreaterThan(0);
    expect(list.body.every((r: any) => r.skills.includes('kubernetes') && r.level === 1)).toBe(true);
    expect((await t.http.get('/api/v1/resources?level=9')).status).toBe(400);
    expect((await t.http.get('/api/v1/resources?skill=nope')).body).toEqual([]);
  });
  it('everything else needs sign-in', async () => {
    for (const [m, u] of [['get', '/me'], ['get', '/me/progress'], ['post', '/profiles'], ['post', '/roadmaps'], ['get', '/roadmaps'], ['patch', '/tasks/x'], ['post', '/resources/suggest']] as const) {
      const r = await (t.http as any)[m](`/api/v1${u}`);
      expect([m + u, r.status]).toEqual([m + u, 401]);
    }
    expect((await t.http.get('/api/v1/me').set('x-dev-user', 'not-an-email')).status).toBe(401);
  });
  it('admin routes reject normal users', async () => {
    expect((await t.as('a@test.dev').get('/admin/llm-stats')).status).toBe(403);
    expect((await t.as('admin@test.dev').get('/admin/llm-stats')).status).toBe(200);
  });
});

describe('profiles', () => {
  it('parses a CV into evidence-backed skills and strips contact details', async () => {
    const p = await uploadProfile(t, 'p1@test.dev');
    expect(p.skills.length).toBeGreaterThan(8);
    for (const s of p.skills) expect(CV_BACKEND).toContain(s.evidence);
    expect(JSON.stringify(p)).not.toMatch(/priya\.sharma@|98765|Park Street/);
    const row = await t.prisma.profile.findUniqueOrThrow({ where: { id: p.id } });
    expect(row.cvText).toMatch(/^v1\./); // encrypted at rest
    expect(row.cvText).not.toContain('Priya');
    const mine = await t.as('p1@test.dev').get(`/profiles/${p.id}`);
    expect(mine.body.skills.find((s: any) => s.slug === 'nestjs')).toBeDefined();
  });
  it('same CV again is reused: no second parse, no second row', async () => {
    const before = await t.prisma.llmCall.count({ where: { purpose: 'parse_cv' } });
    const a = await uploadProfile(t, 'p2@test.dev');
    const b = await uploadProfile(t, 'p2@test.dev', `  ${CV_BACKEND}\n\n\n`);
    expect(b.id).toBe(a.id);
    expect(b.reused).toBe(true);
    expect(await t.prisma.llmCall.count({ where: { purpose: 'parse_cv' } })).toBe(before + 1);
    expect(await t.prisma.profile.count({ where: { user: { email: 'p2@test.dev' } } })).toBe(1);
  });
  it('accepts a text file upload and rejects fakes and oversize files', async () => {
    const ok = await t.as('f1@test.dev').post('/profiles').attach('file', Buffer.from(CV_FRESHER), 'cv.txt');
    expect(ok.status).toBe(201);
    const exe = await t.as('f1@test.dev').post('/profiles').attach('file', Buffer.from('MZ\u0090\u0000\u0003\u0000\u0000\u0000'), 'cv.pdf');
    expect(exe.status).toBe(415);
    const big = await t.as('f1@test.dev').post('/profiles').attach('file', Buffer.concat([Buffer.from('%PDF-1.4\n'), Buffer.alloc(5 * 1024 * 1024 + 10, 65)]), 'big.pdf');
    expect(big.status).toBe(413);
    const bad = await t.as('f1@test.dev').post('/profiles').attach('file', Buffer.from('%PDF-1.4 broken'), 'broken.pdf');
    expect(bad.status).toBe(422);
  });
  it('validates input', async () => {
    expect((await t.as('v@test.dev').post('/profiles').send({})).status).toBe(400);
    expect((await t.as('v@test.dev').post('/profiles').send({ text: 'too short' })).status).toBe(422);
    expect((await t.as('v@test.dev').get('/profiles/not-a-uuid')).status).toBe(400);
  });
  it("one user can't see or change another's profile", async () => {
    const p = await uploadProfile(t, 'owner@test.dev');
    expect((await t.as('other@test.dev').get(`/profiles/${p.id}`)).status).toBe(404);
    expect((await t.as('other@test.dev').patch(`/profiles/${p.id}`).send({ skills: [] })).status).toBe(404);
    expect((await t.as('other@test.dev').get(`/profiles/${p.id}/gaps?role=ai-engineer`)).status).toBe(404);
  });
  it('lets the user correct parsed skills', async () => {
    const p = await uploadProfile(t, 'edit@test.dev');
    const next = p.skills.filter((s) => s.slug !== 'redis').map((s) => ({ slug: s.slug, level: s.slug === 'python' ? 3 : s.level }));
    next.push({ slug: 'python', level: 3 }, { slug: 'rag', level: 2 });
    const r = await t.as('edit@test.dev').patch(`/profiles/${p.id}`).send({ skills: next, currentRole: 'Staff Engineer', yearsExperience: 12 });
    expect(r.status).toBe(200);
    expect(r.body.skills.find((s: any) => s.slug === 'redis')).toBeUndefined();
    expect(r.body.skills.find((s: any) => s.slug === 'rag')).toMatchObject({ level: 2, evidence: '' });
    expect(r.body.currentRole).toBe('Staff Engineer');
    expect(r.body.yearsExperience).toBe(12);
    expect((await t.as('edit@test.dev').patch(`/profiles/${p.id}`).send({ skills: [{ slug: 'made-up', level: 2 }] })).status).toBe(400);
    expect((await t.as('edit@test.dev').patch(`/profiles/${p.id}`).send({ skills: [{ slug: 'python', level: 9 }] })).status).toBe(400);
    const gaps = await t.as('edit@test.dev').get(`/profiles/${p.id}/gaps?role=ai-engineer`);
    expect(gaps.body.gaps.find((g: any) => g.skillSlug === 'rag')).toMatchObject({ have: 2, need: 3 });
    expect((await t.as('edit@test.dev').get(`/profiles/${p.id}/gaps`)).status).toBe(400);
    expect((await t.as('edit@test.dev').get(`/profiles/${p.id}/gaps?role=nope`)).status).toBe(404);
  });
  it('gap preview matches the readiness formula and orders by priority', async () => {
    const p = await uploadProfile(t, 'gap@test.dev');
    const r = await t.as('gap@test.dev').get(`/profiles/${p.id}/gaps?role=backend-lead`);
    expect(r.body.readiness).toBeGreaterThan(30);
    const prios = r.body.gaps.map((g: any) => g.priority);
    expect([...prios].sort((a, b) => b - a)).toEqual(prios);
    expect(r.body.gaps.every((g: any) => g.have < g.need)).toBe(true);
  });
});

describe('roadmap generation', () => {
  const email = 'gen@test.dev';
  let profileId: string;
  let rm: any;
  beforeAll(async () => {
    profileId = (await uploadProfile(t, email)).id;
    rm = await generate(t, email, { profileId, roleSlug: 'ai-engineer', hoursPerWeek: 10 });
  });

  it('produces a ready, schema-valid, budget-respecting plan', async () => {
    expect(rm.status).toBe('ready');
    expect(rm.error).toBeNull();
    expect(rm.promptVersion).toBe('plan-roadmap@1');
    expect(rm.phases.length).toBeGreaterThanOrEqual(3);
    const weeks = new Map<number, number>();
    for (const p of rm.phases) for (const task of p.tasks) weeks.set(task.week, (weeks.get(task.week) ?? 0) + task.estHours);
    expect([...weeks.keys()].sort((a, b) => a - b)).toEqual(Array.from({ length: rm.totalWeeks }, (_, i) => i + 1));
    for (const h of weeks.values()) expect(h).toBeLessThanOrEqual(11 + 1e-9);
    expect(rm.totalWeeks).toBeGreaterThanOrEqual(8);
    expect(rm.totalWeeks).toBeLessThanOrEqual(16);
    expect(rm.gaps[0]).toHaveProperty('skillName');
    expect(rm.progress).toEqual({ done: 0, total: expect.any(Number), percent: 0 });
    expect(rm.currentWeek).toBe(1);
  });
  it('every linked resource is a real, live catalogue entry (no invented links)', async () => {
    const tasks = rm.phases.flatMap((p: any) => p.tasks);
    const linked = tasks.filter((x: any) => x.resource);
    expect(linked.length).toBeGreaterThan(tasks.length * 0.3);
    // the plan's own bar: a real resource, or clearly marked as self-directed
    for (const x of tasks.filter((y: any) => !y.resource)) expect(x.title).toMatch(/self-directed/);
    const rows = await t.prisma.resource.findMany({ where: { id: { in: linked.map((x: any) => x.resource.id) } } });
    expect(rows.length).toBe(new Set(linked.map((x: any) => x.resource.id)).size);
    for (const r of rows) expect(r.linkOk).toBe(true);
    for (const x of linked) expect(x.resource.url).toMatch(/^https?:\/\//);
  });
  it("never re-teaches what the CV rates 3/3, and every task explains its gap", async () => {
    const mastered = new Set(rm.gaps.filter((g: any) => g.have >= 3).map((g: any) => g.skillName));
    for (const p of rm.phases) for (const task of p.tasks) {
      expect(task.why.length).toBeGreaterThan(10);
      for (const m of mastered) expect(task.title.startsWith(`${m}:`)).toBe(false);
    }
    for (const p of rm.phases) expect(p.project.title.length).toBeGreaterThan(0);
  });
  it('logs every model call with tokens, cost and latency but no CV text', async () => {
    const calls = await t.prisma.llmCall.findMany({ where: { roadmapId: rm.id } });
    expect(calls.some((c) => c.purpose === 'plan_roadmap' && c.ok)).toBe(true);
    const cols = Object.keys(calls[0]);
    expect(cols).toEqual(expect.arrayContaining(['inputTokens', 'outputTokens', 'costUsd', 'latencyMs', 'ok']));
    expect(JSON.stringify(calls)).not.toContain('Priya');
  });
  it('the same input by another user hits the cache and costs no model call', async () => {
    const p2 = await uploadProfile(t, 'cache2@test.dev');
    const before = await t.prisma.llmCall.count({ where: { purpose: 'plan_roadmap' } });
    const r2 = await generate(t, 'cache2@test.dev', { profileId: p2.id, roleSlug: 'ai-engineer', hoursPerWeek: 10 });
    expect(r2.status).toBe('ready');
    expect(r2.cacheHit).toBe(true);
    expect(await t.prisma.llmCall.count({ where: { purpose: 'plan_roadmap' } })).toBe(before);
    expect(r2.phases.map((p: any) => p.title)).toEqual(rm.phases.map((p: any) => p.title));
  });
  it('a corrected profile or other hours bypass the cache', async () => {
    const r3 = await generate(t, email, { profileId, roleSlug: 'ai-engineer', hoursPerWeek: 6 });
    expect(r3.cacheHit).toBe(false);
    expect(r3.totalWeeks).toBeGreaterThanOrEqual(rm.totalWeeks);
  });
  it("a roadmap belongs to its owner only", async () => {
    expect((await t.as('stranger@test.dev').get(`/roadmaps/${rm.id}`)).status).toBe(404);
    expect((await t.as('stranger@test.dev').post(`/roadmaps/${rm.id}/replan`)).status).toBe(404);
    expect((await t.as('stranger@test.dev').post('/roadmaps').send({ profileId, roleSlug: 'ai-engineer', hoursPerWeek: 10 })).status).toBe(404);
    expect((await t.as('stranger@test.dev').get(`/roadmaps/${rm.id}/events`)).status).toBe(404);
  });
  it('validates the request body', async () => {
    const e = t.as(email);
    expect((await e.post('/roadmaps').send({ profileId, hoursPerWeek: 10 })).status).toBe(400); // no goal
    expect((await e.post('/roadmaps').send({ profileId, roleSlug: 'x', customGoal: 'abc', hoursPerWeek: 10 })).status).toBe(400); // both
    expect((await e.post('/roadmaps').send({ profileId, roleSlug: 'ai-engineer', hoursPerWeek: 1 })).status).toBe(400);
    expect((await e.post('/roadmaps').send({ profileId, roleSlug: 'ai-engineer', hoursPerWeek: 99 })).status).toBe(400);
    expect((await e.post('/roadmaps').send({ profileId: 'nope', roleSlug: 'ai-engineer', hoursPerWeek: 10 })).status).toBe(400);
    expect((await e.post('/roadmaps').send({ profileId, roleSlug: 'no-such-role', hoursPerWeek: 10 })).status).toBe(404);
  });
  it('a custom goal maps to canonical skills and plans', async () => {
    const r = await generate(t, email, { profileId, customGoal: 'Cloud security architect', hoursPerWeek: 8 });
    expect(r.status).toBe('ready');
    expect(r.roleTitle).toBe('Cloud security architect');
    expect(r.roleSlug).toBeNull();
    expect(r.gaps.length).toBeGreaterThanOrEqual(8);
    expect(await t.prisma.llmCall.count({ where: { purpose: 'custom_goal', roadmapId: r.id } })).toBe(1);
  });
  it('a fresher gets a different (longer, more basic) plan than a senior dev for the same goal', async () => {
    const f = await uploadProfile(t, 'fresh@test.dev', CV_FRESHER);
    const fr = await generate(t, 'fresh@test.dev', { profileId: f.id, roleSlug: 'backend-lead', hoursPerWeek: 10 });
    const sr = await generate(t, email, { profileId, roleSlug: 'backend-lead', hoursPerWeek: 10 });
    expect(fr.readiness).toBeLessThan(sr.readiness);
    const points = (r: any) => r.gaps.reduce((sum: number, g: any) => sum + Math.max(0, g.need - g.have), 0);
    expect(points(fr)).toBeGreaterThan(points(sr));
    expect(fr.totalWeeks).toBeGreaterThanOrEqual(sr.totalWeeks);
    expect(fr.summary).not.toBe(sr.summary);
  });
  it('lists my roadmaps', async () => {
    const l = await t.as(email).get('/roadmaps');
    expect(l.body.length).toBeGreaterThanOrEqual(3);
    expect(l.body[0]).toHaveProperty('progress');
  });
  it('streams status over SSE until the roadmap is ready', async () => {
    const p = await uploadProfile(t, 'sse@test.dev');
    const res = await t.as('sse@test.dev').post('/roadmaps').send({ profileId: p.id, roleSlug: 'gtm-engineer', hoursPerWeek: 9 });
    const port = t.app.getHttpServer().address().port;
    const events: any[] = await new Promise((resolve, reject) => {
      const got: any[] = [];
      // eslint-disable-next-line prefer-const
      let timer: NodeJS.Timeout; // assigned after `req` exists, read inside its callbacks
      const req = http.get({ port, path: `/api/v1/roadmaps/${res.body.id}/events`, headers: { 'x-dev-user': 'sse@test.dev', accept: 'text/event-stream' } }, (r) => {
        expect(r.headers['content-type']).toContain('text/event-stream');
        r.setEncoding('utf8');
        r.on('data', (chunk: string) => { for (const m of chunk.matchAll(/data: (.*)\n/g)) got.push(JSON.parse(m[1])); });
        r.on('end', () => { clearTimeout(timer); resolve(got); });
      });
      req.on('error', reject);
      timer = setTimeout(() => { req.destroy(); reject(new Error(`SSE timeout; got ${JSON.stringify(got)}`)); }, 20_000);
    });
    expect(events[events.length - 1]).toMatchObject({ status: 'ready' });
  });
});

describe('quota and duplicates', () => {
  it('the 6th roadmap of the day is refused with 429', async () => {
    const email = 'quota@test.dev';
    const p = await uploadProfile(t, email);
    const body = { profileId: p.id, roleSlug: 'cloud-devops-engineer', hoursPerWeek: 10 };
    const [a, b] = await Promise.all([t.as(email).post('/roadmaps').send(body), t.as(email).post('/roadmaps').send(body)]);
    expect([a.status, b.status]).toEqual([202, 202]);
    const ids = new Set([a.body.id, b.body.id]);
    await waitFor(async () => (await t.prisma.roadmap.count({ where: { id: { in: [...ids] }, status: 'queued' } })) === 0);
    const used = await t.prisma.roadmap.count({ where: { user: { email } } });
    for (let h = 11; used + (h - 11) < 5; h++) {
      const r = await t.as(email).post('/roadmaps').send({ ...body, hoursPerWeek: h });
      expect(r.status).toBe(202);
      await waitFor(async () => (await t.prisma.roadmap.findUnique({ where: { id: r.body.id } }))?.status !== 'queued');
    }
    const over = await t.as(email).post('/roadmaps').send({ ...body, hoursPerWeek: 30 });
    expect(over.status).toBe(429);
    expect(over.body.message).toMatch(/5 roadmaps a day/);
    expect(await t.prisma.roadmap.count({ where: { user: { email } } })).toBe(5);
  });
});

describe('sanity of the shared validator against stored plans', () => {
  it('stored plan passes the same semantic check the planner uses', async () => {
    const email = 'val@test.dev';
    const p = await uploadProfile(t, email);
    const r = await generate(t, email, { profileId: p.id, roleSlug: 'forward-deployed-engineer', hoursPerWeek: 12 });
    const byWeek = new Map<number, any[]>();
    for (const ph of r.phases) for (const task of ph.tasks) byWeek.set(task.week, [...(byWeek.get(task.week) ?? []), task]);
    const plan: Roadmap = {
      summary: r.summary, totalWeeks: r.totalWeeks,
      phases: r.phases.map((ph: any) => ({
        title: ph.title, goal: ph.goal, project: { title: ph.project.title, brief: ph.project.brief, acceptance: ph.project.acceptance },
        weeks: [...new Set(ph.tasks.map((x: any) => x.week))].sort((a: any, b: any) => a - b).map((w: any) => ({ week: w, focus: 'f', tasks: ph.tasks.filter((x: any) => x.week === w).map((x: any) => ({ title: x.title, why: x.why, estHours: x.estHours, resourceId: x.resource?.id ?? null })) })),
      })),
    };
    expect(Roadmap.safeParse(plan).success).toBe(true);
    const ids = new Set(plan.phases.flatMap((ph) => ph.weeks.flatMap((w) => w.tasks.map((x) => x.resourceId))).filter(Boolean) as string[]);
    expect(validateRoadmapSemantics(plan, { candidateIds: ids, hoursPerWeek: 12, totalWeeks: r.totalWeeks })).toEqual([]);
  });
});

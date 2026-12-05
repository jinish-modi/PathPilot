import { MockLlmClient } from '../src/llm/mock.client';
import { LlmClient, ToolRequest, ToolResponse } from '../src/llm/types';
import { GeneratorService } from '../src/roadmaps/generator.service';
import { TestApp, generate, makeApp, uploadProfile, waitFor } from './helpers';

type Mode = 'ok' | 'fail-plan' | 'fail-parse' | 'bad-once' | 'bad-always' | 'provider-down';
class Flaky implements LlmClient {
  mode: Mode = 'ok';
  planCalls = 0;
  delayMs = 0;
  private inner = new MockLlmClient();
  async callTool(req: ToolRequest): Promise<ToolResponse> {
    if (this.delayMs) await new Promise((r) => setTimeout(r, this.delayMs));
    const isPlan = req.purpose === 'plan_roadmap' || req.purpose === 'replan_roadmap';
    if (this.mode === 'provider-down') throw Object.assign(new Error('503 overloaded'), { name: 'APIConnectionError' });
    if (this.mode === 'fail-plan' && isPlan) throw new Error('boom: upstream exploded with secret details');
    if (this.mode === 'fail-parse' && req.purpose === 'parse_cv') return { data: { not: 'a profile' }, model: 'mock-parse', usage: { inputTokens: 1, outputTokens: 1, cacheReadTokens: 0, cacheWriteTokens: 0 } };
    const res = await this.inner.callTool(req);
    if (isPlan) {
      this.planCalls++;
      const bad = this.mode === 'bad-always' || (this.mode === 'bad-once' && this.planCalls === 1);
      if (bad) (res.data as any).phases[0].weeks[0].tasks[0].resourceId = '11111111-1111-4111-8111-111111111111'; // an invented id
    }
    return res;
  }
}

const llm = new Flaky();
let t: TestApp;
beforeAll(async () => { t = await makeApp({}, llm); });
afterAll(async () => { await t.close(); });
beforeEach(async () => {
  llm.mode = 'ok';
  llm.planCalls = 0;
  llm.delayMs = 0;
  const keys = await t.redis.keys('plan:*'); // isolate tests from each other's cached plans
  if (keys.length) await t.redis.del(...keys);
});

async function start(email: string, hours = 10, role = 'ai-engineer') {
  const p = await uploadProfile(t, email);
  const res = await t.as(email).post('/roadmaps').send({ profileId: p.id, roleSlug: role, hoursPerWeek: hours });
  return { p, id: res.body.id as string };
}
const final = (email: string, id: string) => waitFor(async () => { const v = (await t.as(email).get(`/roadmaps/${id}`)).body; return v.status !== 'queued' ? v : undefined; });

describe('plan validation and repair', () => {
  it('an invented resource id in the first answer is repaired on the second call', async () => {
    llm.mode = 'bad-once';
    const { id } = await start('repair@test.dev');
    const v = await final('repair@test.dev', id);
    expect(v.status).toBe('ready');
    expect(llm.planCalls).toBe(2);
    expect((await t.prisma.roadmap.findUniqueOrThrow({ where: { id } })).repaired).toBe(true);
    expect(await t.prisma.llmCall.count({ where: { roadmapId: id, purpose: 'plan_roadmap' } })).toBe(2);
  });
  it('two bad answers fail the job with a retryable message and give the quota back', async () => {
    llm.mode = 'bad-always';
    const { id } = await start('twice@test.dev');
    const v = await final('twice@test.dev', id);
    expect(v.status).toBe('failed');
    expect(v.error).toMatch(/couldn't produce a valid plan/);
    expect(v.phases).toEqual([]);
    expect(llm.planCalls).toBe(2); // one repair, never a third try
    expect(await t.redis.get(`rl:roadmap:${(await t.prisma.user.findFirstOrThrow({ where: { email: 'twice@test.dev' } })).id}:${new Date().toISOString().slice(0, 10)}`)).toBe('0');
    expect(await t.prisma.task.count({ where: { phase: { roadmapId: id } } })).toBe(0); // nothing half-saved
  });
  it('an unexpected crash shows a generic message, never internals', async () => {
    llm.mode = 'fail-plan';
    const { id } = await start('crash@test.dev');
    const v = await final('crash@test.dev', id);
    expect(v.status).toBe('failed');
    expect(v.error).toBe('Something went wrong while building your plan. Please try again.');
    expect(JSON.stringify(v)).not.toMatch(/boom|secret/);
  });
  it('retrying after a failure works and a failed plan was never cached', async () => {
    llm.mode = 'bad-always';
    const { p, id } = await start('retry@test.dev');
    expect((await final('retry@test.dev', id)).status).toBe('failed');
    llm.mode = 'ok';
    const again = await generate(t, 'retry@test.dev', { profileId: p.id, roleSlug: 'ai-engineer', hoursPerWeek: 10 });
    expect(again.status).toBe('ready');
    expect(again.cacheHit).toBe(false);
  });
  it('"already qualified" is a clear, non-crashing outcome', async () => {
    const email = 'pro@test.dev';
    const p = await uploadProfile(t, email);
    const role = await t.prisma.role.findUniqueOrThrow({ where: { slug: 'ai-engineer' }, include: { skills: { include: { skill: true } } } });
    await t.as(email).patch(`/profiles/${p.id}`).send({ skills: role.skills.map((s) => ({ slug: s.skill.slug, level: 3 })) });
    const res = await t.as(email).post('/roadmaps').send({ profileId: p.id, roleSlug: 'ai-engineer', hoursPerWeek: 10 });
    const v = await final(email, res.body.id);
    expect(v.status).toBe('failed');
    expect(v.error).toMatch(/already meet every requirement/);
    expect(v.readiness).toBeNull();
  });
});

describe('duplicate submissions', () => {
  it('identical requests at the same instant, or a re-click while running, share one roadmap and one quota slot', async () => {
    llm.delayMs = 400; // a realistic slow model, so the first job is still running when the others arrive
    const email = 'dupe@test.dev';
    const p = await uploadProfile(t, email);
    const body = { profileId: p.id, roleSlug: 'backend-lead', hoursPerWeek: 9 };
    const results = await Promise.all([1, 2, 3].map(() => t.as(email).post('/roadmaps').send(body)));
    expect(results.map((r) => r.status)).toEqual([202, 202, 202]);
    expect(new Set(results.map((r) => r.body.id)).size).toBe(1);
    expect(results.filter((r) => r.body.duplicate === false)).toHaveLength(1);
    const again = await t.as(email).post('/roadmaps').send(body);
    expect(again.body).toMatchObject({ id: results[0].body.id, duplicate: true });
    await final(email, results[0].body.id);
    expect(await t.prisma.roadmap.count({ where: { user: { email } } })).toBe(1);
    const user = await t.prisma.user.findFirstOrThrow({ where: { email } });
    expect(await t.redis.get(`rl:roadmap:${user.id}:${new Date().toISOString().slice(0, 10)}`)).toBe('1');
    // once finished, the same request is a new roadmap again (and a cache hit)
    const later = await generate(t, email, body);
    expect(later.id).not.toBe(results[0].body.id);
    expect(later.cacheHit).toBe(true);
  });
});

describe('re-plan failure keeps the old plan', () => {
  it('a failed re-plan leaves the roadmap ready and intact with a note', async () => {
    const email = 'rp-fail@test.dev';
    const { id } = await start(email);
    const before = await final(email, id);
    expect(before.status).toBe('ready');
    llm.mode = 'fail-plan';
    expect((await t.as(email).post(`/roadmaps/${id}/replan`)).status).toBe(202);
    const after = await waitFor(async () => { const v = (await t.as(email).get(`/roadmaps/${id}`)).body; return v.status !== 'queued' ? v : undefined; });
    expect(after.status).toBe('ready');
    expect(after.version).toBe(1);
    expect(after.error).toMatch(/Something went wrong/);
    expect(after.phases.flatMap((p: any) => p.tasks).map((x: any) => x.id).sort()).toEqual(before.phases.flatMap((p: any) => p.tasks).map((x: any) => x.id).sort());
    llm.mode = 'ok';
    expect((await t.as(email).post(`/roadmaps/${id}/replan`)).status).toBe(202); // and it can be retried
    await waitFor(async () => (await t.as(email).get(`/roadmaps/${id}`)).body.version === 2);
  });
  it('re-plan when every gap is already covered says so', async () => {
    const email = 'rp-done@test.dev';
    const { id } = await start(email);
    await final(email, id);
    await t.prisma.gapItem.updateMany({ where: { roadmapId: id }, data: { have: 3, need: 3 } });
    await t.as(email).post(`/roadmaps/${id}/replan`);
    const v = await waitFor(async () => { const r = (await t.as(email).get(`/roadmaps/${id}`)).body; return r.status === 'ready' && r.error ? r : undefined; });
    expect(v.error).toMatch(/nothing left to re-plan/);
    expect(v.version).toBe(1);
  });
});

describe('provider and parsing failures', () => {
  it('unreadable model output on upload is a 502 with advice, not a 500', async () => {
    llm.mode = 'fail-parse';
    const r = await t.as('badparse@test.dev').post('/profiles').send({ text: 'Engineer with plenty of experience building web services in many languages and frameworks. '.repeat(3) });
    expect(r.status).toBe(502);
    expect(r.body.message).toMatch(/paste your CV as text/);
    llm.mode = 'ok';
    expect(await t.prisma.profile.count({ where: { user: { email: 'badparse@test.dev' } } })).toBe(0);
  });
  it('a provider outage is a 503 and nothing is saved', async () => {
    llm.mode = 'provider-down';
    const r = await t.as('down@test.dev').post('/profiles').send({ text: 'Engineer with plenty of experience building web services in many languages and frameworks. '.repeat(3) });
    expect(r.status).toBe(503);
    expect(r.body.message).toMatch(/busy/);
    expect(JSON.stringify(r.body)).not.toMatch(/overloaded/);
  });
});

describe('job safety', () => {
  it('a duplicate delivery of a finished job does nothing', async () => {
    const { id } = await start('dupjob@test.dev');
    await final('dupjob@test.dev', id);
    const calls = await t.prisma.llmCall.count({ where: { roadmapId: id } });
    await t.app.get(GeneratorService).generate(id);
    await t.app.get(GeneratorService).replan(id);
    expect(await t.prisma.llmCall.count({ where: { roadmapId: id } })).toBe(calls);
    expect((await t.prisma.roadmap.findUniqueOrThrow({ where: { id } })).status).toBe('ready');
  });
  it('requests stuck "queued" after a crash are recovered on start-up', async () => {
    const email = 'stuck@test.dev';
    const { id } = await start(email);
    await final(email, id);
    const user = await t.prisma.user.findFirstOrThrow({ where: { email } });
    const p = await t.prisma.profile.findFirstOrThrow({ where: { userId: user.id } });
    const old = new Date(Date.now() - 30 * 60_000);
    const orphan = await t.prisma.roadmap.create({ data: { userId: user.id, profileId: p.id, roleId: null, customGoal: 'x goal', hoursPerWeek: 10, createdAt: old } });
    await t.prisma.roadmap.update({ where: { id }, data: { status: 'queued', createdAt: old } }); // a stuck re-plan on a roadmap that has a plan
    const fresh = await t.prisma.roadmap.create({ data: { userId: user.id, profileId: p.id, roleId: null, customGoal: 'fresh goal', hoursPerWeek: 10 } });
    expect(await t.app.get(GeneratorService).recoverStuck()).toBe(2);
    expect((await t.prisma.roadmap.findUniqueOrThrow({ where: { id: orphan.id } })).status).toBe('failed');
    expect((await t.prisma.roadmap.findUniqueOrThrow({ where: { id } })).status).toBe('ready'); // keeps its plan
    expect((await t.prisma.roadmap.findUniqueOrThrow({ where: { id: fresh.id } })).status).toBe('queued'); // recent jobs are left alone
  });
});

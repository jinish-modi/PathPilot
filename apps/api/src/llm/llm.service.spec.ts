import { Roadmap } from '@pathpilot/shared';
import { AnthropicClient } from './anthropic.client';
import { LlmService } from './llm.service';
import { LlmClient, LlmOutputError, ToolRequest, ToolResponse } from './types';
import { loadConfig } from '../config/config';

const cfg = loadConfig({ DATABASE_URL: 'x', ENCRYPTION_KEY: 'f'.repeat(64) });
const usage = { inputTokens: 100, outputTokens: 50, cacheReadTokens: 0, cacheWriteTokens: 0 };
const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function goodPlan(hours = 10, weeks = 8, rid: string | null = id(1)): Roadmap {
  const mk = (from: number, n: number) => Array.from({ length: n }, (_, k) => ({ week: from + k, focus: 'f', tasks: [{ title: 'a', why: 'b', estHours: hours / 2, resourceId: rid }, { title: 'c', why: 'd', estHours: hours / 2, resourceId: null }] }));
  const ph = (t: string, from: number, n: number) => ({ title: t, goal: 'g', weeks: mk(from, n), project: { title: 'p', brief: 'b', acceptance: ['x'] } });
  return { summary: 's', totalWeeks: weeks, phases: [ph('1', 1, 3), ph('2', 4, 3), ph('3', 7, weeks - 6)] };
}

class Scripted implements LlmClient {
  calls: ToolRequest[] = [];
  constructor(private readonly outputs: unknown[]) {}
  async callTool(req: ToolRequest): Promise<ToolResponse> {
    this.calls.push(req);
    const data = this.outputs[Math.min(this.calls.length - 1, this.outputs.length - 1)];
    if (data instanceof Error) throw data;
    return { data, usage, model: 'claude-sonnet-5-5' };
  }
}

function service(client: LlmClient) {
  const created: any[] = [];
  const prisma: any = { llmCall: { create: async (a: any) => created.push(a.data) } };
  return { svc: new LlmService(client, cfg, prisma), created };
}
const input = (over: object = {}) => ({
  roleTitle: 'AI Engineer', hoursPerWeek: 10, totalWeeks: 8, gaps: [], candidates: [], candidateIds: new Set([id(1)]),
  profile: { name: null, currentRole: null, yearsExperience: 1, roles: [], skills: [] },
  profileJson: '{}', rolesGoalText: 'r', gapsText: 'g', resourcesText: 'x', ...over,
});

describe('LlmService.planRoadmap', () => {
  it('accepts a valid first answer with no repair', async () => {
    const c = new Scripted([goodPlan()]);
    const { svc, created } = service(c);
    const r = await svc.planRoadmap(input());
    expect(r.repaired).toBe(false);
    expect(r.promptVersion).toBe('plan-roadmap@1');
    expect(c.calls).toHaveLength(1);
    expect(created).toHaveLength(1);
    expect(created[0]).toMatchObject({ purpose: 'plan_roadmap', ok: true, inputTokens: 100 });
  });
  it('sends the errors back once and accepts the repaired plan', async () => {
    const bad = goodPlan(10, 8, id(99)); // id not in candidates
    const c = new Scripted([bad, goodPlan()]);
    const r = await service(c).svc.planRoadmap(input());
    expect(r.repaired).toBe(true);
    expect(c.calls).toHaveLength(2);
    const msgs = c.calls[1].messages;
    expect(msgs.map((m) => m.role)).toEqual(['user', 'assistant', 'user']);
    expect(msgs[2].content).toMatch(/not in the candidate list/);
  });
  it('treats a schema failure as repairable too', async () => {
    const c = new Scripted([{ summary: 'x' }, goodPlan()]);
    expect((await service(c).svc.planRoadmap(input())).repaired).toBe(true);
  });
  it('fails after a second invalid answer, never a third call', async () => {
    const c = new Scripted([goodPlan(10, 8, id(98)), goodPlan(10, 8, id(97))]);
    await expect(service(c).svc.planRoadmap(input())).rejects.toBeInstanceOf(LlmOutputError);
    expect(c.calls).toHaveLength(2);
  });
  it('flags over-budget weeks', async () => {
    const c = new Scripted([goodPlan(20), goodPlan(10)]);
    const r = await service(c).svc.planRoadmap(input());
    expect(r.repaired).toBe(true);
    expect(c.calls[1].messages[2].content).toMatch(/budget/);
  });
  it('logs a failed call with ok=false and rethrows', async () => {
    const { svc, created } = service(new Scripted([new Error('network down')]));
    await expect(svc.planRoadmap(input())).rejects.toThrow('network down');
    expect(created[0]).toMatchObject({ ok: false, inputTokens: 0 });
  });
  it('a broken llm_calls insert never breaks the request', async () => {
    const prisma: any = { llmCall: { create: async () => { throw new Error('db down'); } } };
    const svc = new LlmService(new Scripted([goodPlan()]), cfg, prisma);
    await expect(svc.planRoadmap(input())).resolves.toBeDefined();
  });
  it('uses the replan purpose and includes progress in the prompt', async () => {
    const c = new Scripted([goodPlan()]);
    await service(c).svc.planRoadmap(input({ replan: { doneText: '- finished: X' } }));
    expect(c.calls[0].purpose).toBe('replan_roadmap');
    expect(c.calls[0].messages[0].content).toContain('<progress>');
  });
});

describe('LlmService.parseCv / custom goal', () => {
  const skills = [{ slug: 'python', name: 'Python', category: 'foundations', aliases: [] }];
  it('drops skills with fabricated evidence', async () => {
    const out = { name: null, currentRole: null, yearsExperience: 1, roles: [], skills: [{ slug: 'python', level: 2, evidence: 'Built things in Python' }, { slug: 'python', level: 3, evidence: 'made up quote' }] };
    const r = await service(new Scripted([out])).svc.parseCv('I Built things in Python daily', skills);
    expect(r.skills).toEqual([{ slug: 'python', level: 2, evidence: 'Built things in Python' }]);
  });
  it('retries once on invalid JSON then fails clearly', async () => {
    const c = new Scripted([{ nope: true }, { still: 'bad' }]);
    await expect(service(c).svc.parseCv('cv text', skills)).rejects.toThrow(/failed validation twice/);
    expect(c.calls).toHaveLength(2);
  });
  it('custom goal needs at least 3 known skills', async () => {
    const mk = (slugs: string[]) => ({ skills: slugs.map((s) => ({ slug: s, requiredLevel: 2, weight: 1 })) });
    const many = Array.from({ length: 9 }, (_, i) => `unknown-${i}`);
    await expect(service(new Scripted([mk(many)])).svc.proposeCustomSkills('goal', skills)).rejects.toThrow(/too few known skills/);
  });
});

describe('AnthropicClient', () => {
  const fakeSdk = (res: any) => { const calls: any[] = []; return { calls, sdk: { messages: { create: async (a: any) => (calls.push(a), res) } } as any }; };
  const req: ToolRequest = { purpose: 'plan_roadmap', tier: 'plan', system: 'SYS', cachedContext: 'CTX', messages: [{ role: 'user', content: 'hi' }], tool: { name: 'submit_roadmap', description: 'd', schema: { type: 'object' } }, maxTokens: 100, payload: {} };
  const ok = { stop_reason: 'tool_use', content: [{ type: 'text', text: 'ignore' }, { type: 'tool_use', name: 'submit_roadmap', input: { a: 1 } }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 7, cache_creation_input_tokens: 3 } };

  it('forces the tool, caches system blocks, picks the model by tier and maps usage', async () => {
    const f = fakeSdk(ok);
    const c = new AnthropicClient({ apiKey: 'k', parseModel: 'haiku-x', planModel: 'sonnet-x', sdk: f.sdk });
    const r = await c.callTool(req);
    expect(r.data).toEqual({ a: 1 });
    expect(r.model).toBe('sonnet-x');
    expect(r.usage).toEqual({ inputTokens: 10, outputTokens: 5, cacheReadTokens: 7, cacheWriteTokens: 3 });
    expect(f.calls[0].tool_choice).toEqual({ type: 'tool', name: 'submit_roadmap' });
    expect(f.calls[0].system).toEqual([{ type: 'text', text: 'SYS', cache_control: { type: 'ephemeral' } }, { type: 'text', text: 'CTX', cache_control: { type: 'ephemeral' } }]);
    await c.callTool({ ...req, tier: 'parse', cachedContext: undefined });
    expect(f.calls[1].model).toBe('haiku-x');
    expect(f.calls[1].system).toHaveLength(1);
  });
  it('errors clearly on truncation and on a missing tool call', async () => {
    const trunc = new AnthropicClient({ apiKey: 'k', parseModel: 'h', planModel: 's', sdk: fakeSdk({ ...ok, stop_reason: 'max_tokens' }).sdk });
    await expect(trunc.callTool(req)).rejects.toThrow(/cut off/);
    const none = new AnthropicClient({ apiKey: 'k', parseModel: 'h', planModel: 's', sdk: fakeSdk({ stop_reason: 'end_turn', content: [{ type: 'text', text: 'hi' }], usage: {} }).sdk });
    await expect(none.callTool(req)).rejects.toThrow(/did not call/);
  });
});

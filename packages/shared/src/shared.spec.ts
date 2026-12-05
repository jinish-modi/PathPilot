import { scoreGaps, suggestWeeks, validateRoadmapSemantics, stripPii, computeStreak, weeksBehind, currentWeek, checkUrl, buildNudgeEmail, Roadmap, CreateRoadmapBody, isOkStatus } from './index';

const req = [
  { skillSlug: 'python', requiredLevel: 3, weight: 2 },
  { skillSlug: 'rag', requiredLevel: 2, weight: 3 },
  { skillSlug: 'docker', requiredLevel: 2, weight: 1 },
];

describe('scoreGaps', () => {
  it('computes readiness as weighted min(have,need)/need', () => {
    const r = scoreGaps({ python: 3, rag: 0, docker: 2 }, req);
    // got = 2*3 + 0 + 1*2 = 8 ; total = 6+6+2 = 14
    expect(r.readiness).toBe(Math.round((8 / 14) * 100));
    expect(r.gaps.map((g) => g.skillSlug)).toEqual(['rag']);
  });
  it('caps credit at the required level', () => {
    expect(scoreGaps({ python: 3, rag: 3, docker: 3 }, req).readiness).toBe(100);
  });
  it('sorts gaps by weight*(need-have) with stable tiebreak', () => {
    const r = scoreGaps({}, req);
    expect(r.gaps.map((g) => g.skillSlug)).toEqual(['python', 'rag', 'docker']);
    expect(r.gaps[0].priority).toBe(6); // python and rag tie on 6; slug breaks the tie
  });
  it('handles empty requirements', () => {
    expect(scoreGaps({ a: 3 }, []).readiness).toBe(0);
  });
  it('suggestWeeks clamps 8..16', () => {
    expect(suggestWeeks(scoreGaps({}, [{ skillSlug: 'a', requiredLevel: 1, weight: 1 }]).gaps, 10)).toBe(8);
    expect(suggestWeeks(scoreGaps({}, req).gaps, 3)).toBe(16);
    expect(suggestWeeks(scoreGaps({}, req).gaps, 10)).toBe(Math.min(16, Math.max(8, Math.ceil((7 * 12) / 10))));
  });
});

const id = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
function plan(totalWeeks: number, hours: number, rid: string | null = id(1)): Roadmap {
  const per = Math.floor(totalWeeks / 3);
  const phases = [0, 1, 2].map((p) => {
    const n = p === 2 ? totalWeeks - per * 2 : per;
    return {
      title: `P${p}`, goal: 'g',
      weeks: Array.from({ length: n }, (_, k) => ({
        week: p * per + k + 1, focus: 'f',
        tasks: [{ title: 'a', why: 'b', estHours: hours / 2, resourceId: rid }, { title: 'c', why: 'd', estHours: hours / 2, resourceId: null }],
      })),
      project: { title: 'proj', brief: 'b', acceptance: ['x'] },
    };
  });
  return { summary: 's', totalWeeks, phases };
}

describe('validateRoadmapSemantics', () => {
  const ctx = { candidateIds: new Set([id(1)]), hoursPerWeek: 10, totalWeeks: 9 };
  it('accepts a valid plan', () => {
    const p = plan(9, 10);
    expect(Roadmap.safeParse(p).success).toBe(true);
    expect(validateRoadmapSemantics(p, ctx)).toEqual([]);
  });
  it('allows up to 110% hours but not more', () => {
    expect(validateRoadmapSemantics(plan(9, 11), ctx)).toEqual([]);
    expect(validateRoadmapSemantics(plan(9, 11.5), ctx).some((e) => e.includes('budget'))).toBe(true);
  });
  it('rejects ids outside the candidate list', () => {
    expect(validateRoadmapSemantics(plan(9, 10, id(2)), ctx).some((e) => e.includes('not in the candidate list'))).toBe(true);
  });
  it('rejects wrong totalWeeks and gaps in numbering', () => {
    expect(validateRoadmapSemantics(plan(10, 10), ctx).length).toBeGreaterThan(0);
    const p = plan(9, 10);
    p.phases[1].weeks[0].week = 99;
    expect(validateRoadmapSemantics(p, ctx).some((e) => e.includes('week numbers'))).toBe(true);
  });
});

describe('stripPii', () => {
  it('removes email, phone, address and profile links', () => {
    const t = stripPii('Mail me: jane.doe@example.com or +91 98765 43210.\n12 Park Street\nhttps://linkedin.com/in/jane\nBuilt API with 99.9% uptime in 2019-2021');
    expect(t).not.toMatch(/jane\.doe|98765|Park Street|linkedin/);
    expect(t).toContain('99.9% uptime');
    expect(t).toContain('2019-2021');
  });
});

describe('streak and progress', () => {
  const now = new Date('2027-01-10T10:00:00Z');
  it('counts consecutive days ending today or yesterday', () => {
    const d = (s: string) => new Date(`${s}T08:00:00Z`);
    expect(computeStreak([d('2027-01-10'), d('2027-01-09'), d('2027-01-08'), d('2027-01-06')], now, 'UTC')).toBe(3);
    expect(computeStreak([d('2027-01-09'), d('2027-01-08')], now, 'UTC')).toBe(2);
    expect(computeStreak([d('2027-01-07')], now, 'UTC')).toBe(0);
    expect(computeStreak([], now, 'UTC')).toBe(0);
  });
  it('respects the user timezone and falls back on a bad zone', () => {
    const late = new Date('2027-01-09T20:30:00Z'); // 02:00 on Jan 10 in Kolkata
    expect(computeStreak([late], new Date('2027-01-10T05:00:00Z'), 'Asia/Kolkata')).toBe(1);
    expect(computeStreak([late], new Date('2027-01-09T21:00:00Z'), 'Not/AZone')).toBe(1);
  });
  it('weeksBehind and currentWeek', () => {
    const start = new Date('2027-01-01T00:00:00Z');
    const n = new Date('2027-01-23T00:00:00Z'); // 3 full weeks elapsed
    expect(weeksBehind({ startDate: start, now: n, totalWeeks: 8, weekDone: { 1: { done: 3, total: 3 }, 2: { done: 1, total: 3 }, 3: { done: 0, total: 2 }, 4: { done: 0, total: 2 } } })).toBe(2);
    expect(currentWeek(start, n, 8)).toBe(4);
    expect(currentWeek(start, new Date('2026-12-01'), 8)).toBe(1);
    expect(currentWeek(start, new Date('2028-01-01'), 8)).toBe(8);
  });
});

describe('checkUrl', () => {
  const mk = (map: Record<string, number>) => (async (_u: any, init: any) => ({ status: map[init.method] ?? 500, body: null })) as unknown as typeof fetch;
  it('ok on HEAD 200', async () => expect((await checkUrl('http://x', { fetchImpl: mk({ HEAD: 200 }) })).ok).toBe(true));
  it('falls back to GET when HEAD is rejected', async () => expect((await checkUrl('http://x', { fetchImpl: mk({ HEAD: 405, GET: 200 }) })).ok).toBe(true));
  it('fails on 404 for both', async () => expect((await checkUrl('http://x', { fetchImpl: mk({ HEAD: 404, GET: 404 }) })).ok).toBe(false));
  it('reports network errors', async () => {
    const f = (async () => { throw new Error('boom'); }) as unknown as typeof fetch;
    const r = await checkUrl('http://x', { fetchImpl: f });
    expect(r).toEqual({ ok: false, error: 'boom' });
  });
  it('status classes', () => { expect(isOkStatus(403)).toBe(true); expect(isOkStatus(404)).toBe(false); expect(isOkStatus(500)).toBe(false); });
});

describe('CreateRoadmapBody', () => {
  const base = { profileId: id(5), hoursPerWeek: 10 };
  it('needs exactly one goal', () => {
    expect(CreateRoadmapBody.safeParse(base).success).toBe(false);
    expect(CreateRoadmapBody.safeParse({ ...base, roleSlug: 'a', customGoal: 'bbb' }).success).toBe(false);
    expect(CreateRoadmapBody.safeParse({ ...base, roleSlug: 'ai-engineer' }).success).toBe(true);
    expect(CreateRoadmapBody.safeParse({ ...base, roleSlug: 'ai-engineer', hoursPerWeek: 2 }).success).toBe(false);
  });
});

describe('nudge email', () => {
  it('escapes html and handles done weeks', () => {
    const e = buildNudgeEmail({ name: 'Ann <b>', roleTitle: 'AI Engineer', week: 2, totalWeeks: 8, appUrl: 'https://x.dev/', roadmapId: 'r1', streak: 0, tasks: [{ title: '<script>', estHours: 2, resourceTitle: 'T', resourceUrl: 'https://a.b' }] });
    expect(e.html).not.toContain('<script>');
    expect(e.subject).toContain('1 task to go');
    expect(e.text).toContain('https://x.dev/roadmap/r1');
    expect(buildNudgeEmail({ name: null, roleTitle: 'R', week: 1, totalWeeks: 8, appUrl: 'u', roadmapId: 'r', streak: 3, tasks: [] }).subject).toContain('done');
  });
});

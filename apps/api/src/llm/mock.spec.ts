import { Roadmap, validateRoadmapSemantics } from '@pathpilot/shared';
import { customGoalOffline, parseCvOffline, planOffline } from './mock.client';
import { CanonSkill, PlanPayload } from './payloads';
import { loadData } from '../seed/seed.service';

const data = loadData();
const canon: CanonSkill[] = data.skills.map((s) => ({ slug: s.slug, name: s.name, category: s.category, aliases: s.aliases }));
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;

function payload(hours: number, weeks: number, nGaps: number, nCands: number): PlanPayload {
  const gaps = canon.slice(0, nGaps).map((s, i) => ({ slug: s.slug, name: s.name, have: i % 3, need: 3, weight: 3 - (i % 3) }));
  const candidates = Array.from({ length: nCands }, (_, i) => ({ id: uuid(i + 1), title: `Resource ${i}`, skill: gaps[i % Math.max(1, gaps.length)]?.slug ?? 'x', level: 1 + (i % 3), hours: [0.5, 1, 3, 12, 40][i % 5] }));
  return { roleTitle: 'AI Engineer', hoursPerWeek: hours, totalWeeks: weeks, firstWeek: 1, gaps, candidates, profile: { name: null, currentRole: 'Dev', yearsExperience: 3, roles: [], skills: [] } };
}

describe('offline planner always satisfies the validator', () => {
  it('across hours 3-40, weeks 8-16, few/many gaps, with and without resources', () => {
    let n = 0;
    for (const hours of [3, 4, 5, 8, 10, 12, 15, 20, 40]) {
      for (const weeks of [8, 9, 11, 12, 13, 16]) {
        for (const nGaps of [1, 2, 5, 8, 14]) {
          for (const nCands of [0, 3, 40]) {
            const p = payload(hours, weeks, nGaps, nCands);
            const plan = planOffline(p);
            const parsed = Roadmap.safeParse(plan);
            if (!parsed.success) throw new Error(`schema: ${JSON.stringify({ hours, weeks, nGaps, nCands })} ${parsed.error.message.slice(0, 300)}`);
            const errs = validateRoadmapSemantics(parsed.data, { candidateIds: new Set(p.candidates.map((c) => c.id)), hoursPerWeek: hours, totalWeeks: weeks });
            if (errs.length) throw new Error(`semantic: ${JSON.stringify({ hours, weeks, nGaps, nCands })} ${errs[0]}`);
            n++;
          }
        }
      }
    }
    expect(n).toBe(9 * 6 * 5 * 3);
  });
  it('handles a plan with no gaps without crashing', () => {
    const p = { ...payload(10, 8, 1, 0), gaps: [] };
    expect(Roadmap.safeParse(planOffline(p)).success).toBe(true);
  });
});

describe('offline CV parser', () => {
  const cv = `Alex Kim
Senior Platform Engineer | Foo Inc | 2016 - Present
- Led migration to Kubernetes (EKS) and wrote Terraform modules for 40 services
- Built CI/CD pipelines with GitHub Actions
- Docker images, Prometheus and Grafana dashboards
Junior Developer | Bar Ltd | 2013 - 2016
- Wrote Python scripts`;
  const out = parseCvOffline({ cvText: cv, skills: canon });
  it('extracts name, roles, years and cited skills', () => {
    expect(out.name).toBe('Alex Kim');
    expect(out.currentRole).toBe('Senior Platform Engineer');
    expect(out.yearsExperience).toBe(new Date().getFullYear() - 2013);
    const bySlug = Object.fromEntries(out.skills.map((s) => [s.slug, s]));
    expect(bySlug['kubernetes'].level).toBeGreaterThanOrEqual(2);
    expect(bySlug['terraform']).toBeDefined();
    expect(bySlug['python'].level).toBe(2);
  });
  it('every evidence line is quoted verbatim from the CV', () => {
    for (const s of out.skills) expect(cv).toContain(s.evidence);
  });
  it('does not match skills inside longer words', () => {
    const r = parseCvOffline({ cvText: 'I enjoy gitting the newspaper and cooking ragu sauce for the drag race.', skills: canon });
    expect(r.skills.map((s) => s.slug)).not.toEqual(expect.arrayContaining(['git', 'rag']));
  });
  it('returns an empty profile for text with no skills', () => {
    const r = parseCvOffline({ cvText: 'Hello world', skills: canon });
    expect(r.skills).toEqual([]);
    expect(r.yearsExperience).toBe(0);
  });
});

describe('offline custom goal', () => {
  it('returns 8-12 distinct canonical skills for any goal', () => {
    for (const goal of ['Cloud security architect', 'Prompt engineer for sales teams', 'asdfgh qwerty', 'Data engineer', 'Staff backend engineer']) {
      const r = customGoalOffline({ goal, skills: canon });
      expect(r.skills.length).toBeGreaterThanOrEqual(8);
      expect(r.skills.length).toBeLessThanOrEqual(12);
      expect(new Set(r.skills.map((s) => s.slug)).size).toBe(r.skills.length);
      for (const s of r.skills) expect(canon.some((c) => c.slug === s.slug)).toBe(true);
    }
  });
  it('leans on the right category', () => {
    const r = customGoalOffline({ goal: 'Cloud security engineer', skills: canon });
    expect(r.skills.slice(0, 5).some((s) => canon.find((c) => c.slug === s.slug)?.category === 'security')).toBe(true);
  });
});

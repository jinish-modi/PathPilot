import { ParsedProfile } from '@pathpilot/shared';
import { sanitizeParsed } from './sanitize';
import { costUsd, priceFor } from './pricing';
import { loadPrompt, fill } from './prompts';

const cv = 'Jane Doe\nBuilt APIs with Python and FastAPI for 3 years.\nLed a  team of  four.';
const base: ParsedProfile = { name: ' Jane ', currentRole: '', yearsExperience: 3, roles: [' Dev ', ''], skills: [] };
const canon = new Set(['python', 'tech-leadership', 'rag']);

describe('sanitizeParsed', () => {
  it('keeps skills whose evidence is quoted from the CV (whitespace/case-insensitive)', () => {
    const r = sanitizeParsed({ ...base, skills: [{ slug: 'python', level: 2, evidence: 'built apis with python  and FastAPI' }, { slug: 'tech-leadership', level: 1, evidence: 'Led a team of four.' }] }, canon, cv);
    expect(r.skills.map((s) => s.slug)).toEqual(['python', 'tech-leadership']);
    expect(r.name).toBe('Jane');
    expect(r.currentRole).toBeNull();
    expect(r.roles).toEqual(['Dev']);
  });
  it('drops invented skills: unknown slug, level 0, missing or fabricated evidence', () => {
    const r = sanitizeParsed({ ...base, skills: [
      { slug: 'rag', level: 3, evidence: 'Built RAG pipelines at scale' }, // not in CV
      { slug: 'kubernetes', level: 2, evidence: 'Built APIs with Python' }, // not canonical
      { slug: 'python', level: 0, evidence: 'Built APIs with Python' },
      { slug: 'tech-leadership', level: 2, evidence: '   ' },
    ] }, canon, cv);
    expect(r.skills).toEqual([]);
  });
  it('de-duplicates by highest level', () => {
    const r = sanitizeParsed({ ...base, skills: [{ slug: 'python', level: 1, evidence: 'Python and FastAPI' }, { slug: 'python', level: 3, evidence: 'Built APIs with Python' }] }, canon, cv);
    expect(r.skills).toEqual([{ slug: 'python', level: 3, evidence: 'Built APIs with Python' }]);
  });
});

describe('pricing', () => {
  const u = { inputTokens: 10_000, outputTokens: 2_000, cacheReadTokens: 50_000, cacheWriteTokens: 0 };
  it('prices by model family with cache reads at 10%', () => {
    expect(costUsd('claude-haiku-5-5', u)).toBeCloseTo((10_000 * 1 + 2_000 * 5 + 50_000 * 0.1) / 1e6, 6);
    expect(costUsd('claude-sonnet-5-5', u)).toBeCloseTo((10_000 * 3 + 2_000 * 15 + 50_000 * 0.3) / 1e6, 6);
  });
  it('honours overrides and ignores malformed ones', () => {
    expect(priceFor('m', '{"m":{"in":9,"out":9}}')).toEqual({ in: 9, out: 9 });
    expect(priceFor('claude-haiku-5-5', '{not json')).toEqual({ in: 1, out: 5 });
    expect(priceFor('unknown-model').in).toBe(3);
  });
});

describe('prompts', () => {
  it('loads versioned prompts and fills placeholders', () => {
    const p = loadPrompt('plan-roadmap');
    expect(p.id).toBe('plan-roadmap@1');
    expect(fill(p.body, { hoursPerWeek: 7, totalWeeks: 9, firstWeek: 1, lastWeek: 9 })).toMatch(/7 hours[\s\S]*exactly 9 weeks/);
    expect(loadPrompt('parse-cv').version).toBe(1);
    expect(loadPrompt('custom-goal').body).toContain('submit_goal_skills');
  });
});

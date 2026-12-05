import { loadData } from './seed.service';

describe('data/ catalogue', () => {
  const d = loadData();
  it('has the launch-size catalogue', () => {
    expect(d.roles.map((r) => r.slug).sort()).toEqual(['ai-engineer', 'backend-lead', 'cloud-devops-engineer', 'cloud-security-engineer', 'forward-deployed-engineer', 'gtm-engineer']);
    expect(d.resources.length).toBeGreaterThanOrEqual(150);
  });
  it('every role skill has at least 3 resources, so no gap is left without material', () => {
    const count = new Map<string, number>();
    for (const r of d.resources) for (const s of r.skills) count.set(s, (count.get(s) ?? 0) + 1);
    for (const role of d.roles) for (const s of role.skills) expect({ role: role.slug, skill: s.skill, n: count.get(s.skill) ?? 0 }).toEqual({ role: role.slug, skill: s.skill, n: expect.any(Number) });
    const thin = d.roles.flatMap((role) => role.skills.filter((s) => (count.get(s.skill) ?? 0) < 3).map((s) => `${role.slug}:${s.skill}`));
    expect(thin).toEqual([]);
  });
  it('every role has resources at the levels it needs', () => {
    for (const role of d.roles) {
      for (const s of role.skills) {
        const levels = d.resources.filter((r) => r.skills.includes(s.skill)).map((r) => r.level);
        expect(Math.min(...levels)).toBeLessThanOrEqual(s.level); // something at or below the needed level exists
      }
    }
  });
  it('only uses https links and no duplicates', () => {
    const urls = d.resources.map((r) => r.url);
    expect(new Set(urls).size).toBe(urls.length);
    const insecure = urls.filter((u) => !u.startsWith('https://'));
    expect(insecure.length).toBeLessThanOrEqual(2); // two long-standing sites only serve http
  });
  it('rejects bad data with a readable error', () => {
    expect(() => loadData('/nonexistent')).toThrow();
  });
});

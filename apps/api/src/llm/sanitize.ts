import { ParsedProfile } from '@pathpilot/shared';

const norm = (s: string) => s.toLowerCase().replace(/\s+/g, ' ').replace(/[“”]/g, '"').replace(/[‘’]/g, "'").trim();

/**
 * Keep only skills that (a) exist in the canonical list, (b) are rated 1-3 and (c) quote evidence that really appears in the CV.
 * Requiring a verifiable quote is what cuts made-up skills.
 */
export function sanitizeParsed(parsed: ParsedProfile, canonical: Set<string>, cvText: string): ParsedProfile {
  const hay = norm(cvText);
  const best = new Map<string, ParsedProfile['skills'][number]>();
  for (const s of parsed.skills) {
    if (!canonical.has(s.slug) || s.level < 1) continue;
    const ev = s.evidence.trim();
    if (!ev || !hay.includes(norm(ev))) continue;
    const prev = best.get(s.slug);
    if (!prev || s.level > prev.level) best.set(s.slug, { ...s, evidence: ev.slice(0, 400) });
  }
  return {
    ...parsed,
    name: parsed.name?.trim() || null,
    currentRole: parsed.currentRole?.trim() || null,
    roles: parsed.roles.map((r) => r.trim()).filter(Boolean).slice(0, 20),
    skills: [...best.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
  };
}

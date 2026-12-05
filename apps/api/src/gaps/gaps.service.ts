import { Injectable } from '@nestjs/common';
import { GapResult, ParsedProfile, Requirement, scoreGaps } from '@pathpilot/shared';
import { PrismaService } from '../prisma/prisma.service';

export interface NamedGap {
  skillSlug: string;
  skillName: string;
  have: number;
  need: number;
  weight: number;
  priority: number;
  evidence: string | null;
}
export interface GapAnalysis {
  readiness: number;
  gaps: NamedGap[];
  items: NamedGap[];
}

@Injectable()
export class GapsService {
  constructor(private readonly prisma: PrismaService) {}

  /** Pure scoring (see @pathpilot/shared) plus skill names and the CV evidence line for each skill the person already has. */
  async analyse(profile: ParsedProfile, requirements: Requirement[]): Promise<GapAnalysis> {
    const levels: Record<string, number> = {};
    const evidence = new Map<string, string>();
    for (const s of profile.skills) {
      levels[s.slug] = s.level;
      if (s.evidence) evidence.set(s.slug, s.evidence);
    }
    const result: GapResult = scoreGaps(levels, requirements);
    const names = new Map((await this.prisma.skill.findMany({ where: { slug: { in: requirements.map((r) => r.skillSlug) } }, select: { slug: true, name: true } })).map((s) => [s.slug, s.name]));
    const name = (g: { skillSlug: string; have: number; need: number; weight: number; priority: number }): NamedGap => ({
      ...g,
      skillName: names.get(g.skillSlug) ?? g.skillSlug,
      evidence: evidence.get(g.skillSlug) ?? null,
    });
    return { readiness: result.readiness, gaps: result.gaps.map(name), items: result.items.map(name) };
  }
}

import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { z } from 'zod';
import { SuggestResourceBody } from '@pathpilot/shared';
import { tooMany } from '../common/http';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { EmbeddingsService, toVectorLiteral } from './embeddings.service';

export interface ResourceView {
  id: string;
  title: string;
  url: string;
  provider: string;
  type: string;
  level: number;
  estHours: number;
  free: boolean;
  description: string;
  skills: string[];
}

export interface Candidate extends ResourceView {
  distance: number;
  forSkill: string;
}

type Row = { id: string; title: string; url: string; provider: string; type: string; level: number; est_hours: number; free: boolean; description: string; skill_ids: string[]; distance: number };

@Injectable()
export class ResourcesService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly embeddings: EmbeddingsService,
    @Inject(REDIS) private readonly redis: Redis,
  ) {}

  /**
   * Filtered vector search: free, link_ok, tagged with the skill, level in range. Returns the closest `limit` by cosine distance.
   * This is the only source of resource ids the planner may use.
   */
  async searchForSkill(skill: { id: string; slug: string; name: string }, opts: { minLevel: number; maxLevel: number; limit: number; roleTitle?: string }): Promise<Candidate[]> {
    const q = await this.embeddings.embedOne(`${skill.name} ${skill.slug.replace(/-/g, ' ')} tutorial for ${opts.roleTitle ?? 'developers'}`, 'query');
    const rows = await this.prisma.$queryRaw<Row[]>`
      SELECT id, title, url, provider, type, level, est_hours, free, description, skill_ids,
             (embedding <=> ${toVectorLiteral(q)}::vector) AS distance
      FROM resources
      WHERE link_ok = true AND free = true AND embedding IS NOT NULL
        AND skill_ids @> ARRAY[${skill.id}]::uuid[]
        AND level BETWEEN ${opts.minLevel} AND ${opts.maxLevel}
      ORDER BY embedding <=> ${toVectorLiteral(q)}::vector
      LIMIT ${opts.limit}`;
    const views = await this.toViews(rows);
    return views.map((r, i) => ({ ...r, distance: Number(rows[i].distance), forSkill: skill.slug }));
  }

  async list(opts: { skill?: string; level?: number; limit?: number; offset?: number }): Promise<ResourceView[]> {
    let skillId: string | undefined;
    if (opts.skill) {
      const s = await this.prisma.skill.findUnique({ where: { slug: opts.skill } });
      if (!s) return [];
      skillId = s.id;
    }
    const rows = await this.prisma.resource.findMany({
      where: { linkOk: true, ...(skillId ? { skillIds: { has: skillId } } : {}), ...(opts.level ? { level: opts.level } : {}) },
      orderBy: [{ level: 'asc' }, { title: 'asc' }],
      take: Math.min(100, Math.max(1, opts.limit ?? 50)),
      skip: Math.max(0, opts.offset ?? 0),
    });
    const skills = await this.skillSlugs(rows.flatMap((r) => r.skillIds));
    return rows.map((r) => ({
      id: r.id, title: r.title, url: r.url, provider: r.provider, type: r.type, level: r.level, estHours: r.estHours, free: r.free, description: r.description,
      skills: r.skillIds.map((id) => skills.get(id)).filter((x): x is string => Boolean(x)),
    }));
  }

  async suggest(userId: string, body: z.infer<typeof SuggestResourceBody>) {
    const key = `rl:suggest:${userId}:${new Date().toISOString().slice(0, 10)}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 26 * 3600);
    if (n > 10) throw tooMany('You can suggest up to 10 resources a day.');
    const dup = await this.prisma.resource.findUnique({ where: { url: body.url } });
    if (dup) return { status: 'exists', id: dup.id };
    const row = await this.prisma.resourceSuggestion.create({ data: { userId, title: body.title, url: body.url, skill: body.skill ?? null, note: body.note ?? null } });
    return { status: 'pending', id: row.id };
  }

  async skillSlugs(ids: string[]): Promise<Map<string, string>> {
    const uniq = [...new Set(ids)];
    if (!uniq.length) return new Map();
    const rows = await this.prisma.skill.findMany({ where: { id: { in: uniq } }, select: { id: true, slug: true } });
    return new Map(rows.map((r) => [r.id, r.slug]));
  }

  private async toViews(rows: Row[]): Promise<ResourceView[]> {
    const slugs = await this.skillSlugs(rows.flatMap((r) => r.skill_ids));
    return rows.map((r) => ({
      id: r.id, title: r.title, url: r.url, provider: r.provider, type: r.type, level: r.level, estHours: r.est_hours, free: r.free, description: r.description,
      skills: r.skill_ids.map((id) => slugs.get(id)).filter((x): x is string => Boolean(x)),
    }));
  }
}

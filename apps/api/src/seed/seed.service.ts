import { Injectable, Logger } from '@nestjs/common';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parse } from 'yaml';
import { z } from 'zod';
import { uuidV5 } from '../common/crypto';
import { PrismaService } from '../prisma/prisma.service';
import { EmbeddingsService, toVectorLiteral } from '../resources/embeddings.service';

const SkillsFile = z.object({
  skills: z.array(z.object({ slug: z.string(), name: z.string(), category: z.string(), aliases: z.array(z.string()).default([]) })),
});
const RoleFile = z.object({
  slug: z.string(),
  title: z.string(),
  description: z.string(),
  skills: z.array(z.object({ skill: z.string(), level: z.number().int().min(1).max(3), weight: z.number().positive() })).min(5),
});
const ResourcesFile = z.object({
  resources: z.array(
    z.object({
      title: z.string().min(3),
      url: z.string().url(),
      provider: z.string(),
      type: z.enum(['course', 'doc', 'video', 'book']),
      skills: z.array(z.string()).min(1),
      level: z.number().int().min(1).max(3),
      hours: z.number().positive().max(100),
      description: z.string().default(''),
      free: z.boolean().default(true),
    }),
  ),
});

export const dataDir = () => process.env.DATA_DIR ?? join(__dirname, '../../../../data');
const read = (p: string) => parse(readFileSync(p, 'utf8'));

export interface CanonicalData {
  skills: z.infer<typeof SkillsFile>['skills'];
  roles: z.infer<typeof RoleFile>[];
  resources: (z.infer<typeof ResourcesFile>['resources'][number])[];
}

/** Load + cross-validate the YAML in data/. Throws a readable error for unknown skills or duplicate URLs. */
export function loadData(dir = dataDir()): CanonicalData {
  const skills = SkillsFile.parse(read(join(dir, 'skills.yaml'))).skills;
  const slugs = new Set<string>();
  for (const s of skills) {
    if (slugs.has(s.slug)) throw new Error(`Duplicate skill slug: ${s.slug}`);
    slugs.add(s.slug);
  }
  const roles = readdirSync(join(dir, 'roles')).filter((f) => f.endsWith('.yaml')).sort().map((f) => RoleFile.parse(read(join(dir, 'roles', f))));
  for (const r of roles) for (const s of r.skills) if (!slugs.has(s.skill)) throw new Error(`Role ${r.slug} references unknown skill ${s.skill}`);
  const resources = readdirSync(join(dir, 'resources')).filter((f) => f.endsWith('.yaml')).sort().flatMap((f) => ResourcesFile.parse(read(join(dir, 'resources', f))).resources);
  const urls = new Set<string>();
  for (const r of resources) {
    if (urls.has(r.url)) throw new Error(`Duplicate resource url: ${r.url}`);
    urls.add(r.url);
    for (const s of r.skills) if (!slugs.has(s)) throw new Error(`Resource "${r.title}" references unknown skill ${s}`);
  }
  return { skills, roles, resources };
}

@Injectable()
export class SeedService {
  private readonly log = new Logger(SeedService.name);
  constructor(private readonly prisma: PrismaService, private readonly embeddings: EmbeddingsService) {}

  /** Idempotent: safe to run on every deploy. Resource ids are derived from the URL so they are stable across environments. */
  async seedAll(opts: { dir?: string; embed?: boolean } = {}) {
    const data = loadData(opts.dir);

    for (const s of data.skills) {
      await this.prisma.skill.upsert({ where: { slug: s.slug }, update: { name: s.name, category: s.category, aliases: s.aliases }, create: { slug: s.slug, name: s.name, category: s.category, aliases: s.aliases } });
    }
    const skillRows = await this.prisma.skill.findMany();
    const skillId = new Map(skillRows.map((s) => [s.slug, s.id]));
    const skillName = new Map(skillRows.map((s) => [s.id, s.name]));

    for (const r of data.roles) {
      const role = await this.prisma.role.upsert({ where: { slug: r.slug }, update: { title: r.title, description: r.description }, create: { slug: r.slug, title: r.title, description: r.description } });
      await this.prisma.$transaction([
        this.prisma.roleSkill.deleteMany({ where: { roleId: role.id } }),
        this.prisma.roleSkill.createMany({ data: r.skills.map((s) => ({ roleId: role.id, skillId: skillId.get(s.skill)!, requiredLevel: s.level, weight: s.weight })) }),
      ]);
    }

    for (const r of data.resources) {
      const fields = { title: r.title, url: r.url, provider: r.provider, type: r.type, skillIds: r.skills.map((s) => skillId.get(s)!), level: r.level, estHours: r.hours, free: r.free, description: r.description };
      await this.prisma.resource.upsert({ where: { url: r.url }, update: fields, create: { id: uuidV5(r.url), ...fields } });
    }
    // Resources removed from YAML: delete if unused, otherwise hide from retrieval but keep existing plans intact.
    const urls = data.resources.map((r) => r.url);
    await this.prisma.resource.deleteMany({ where: { url: { notIn: urls }, tasks: { none: {} } } });
    await this.prisma.resource.updateMany({ where: { url: { notIn: urls } }, data: { linkOk: false } });

    let embedded = 0;
    if (opts.embed !== false) {
      const rows = await this.prisma.resource.findMany({ where: { url: { in: urls } } });
      const texts = rows.map((r) => `${r.title}. ${r.description} Skills: ${r.skillIds.map((id) => skillName.get(id)).filter(Boolean).join(', ')}. Level ${r.level}.`);
      const vecs = await this.embeddings.embed(texts, 'document');
      for (const [i, r] of rows.entries()) {
        await this.prisma.$executeRaw`UPDATE resources SET embedding = ${toVectorLiteral(vecs[i])}::vector WHERE id = ${r.id}::uuid`;
        embedded++;
      }
    }
    const summary = { skills: data.skills.length, roles: data.roles.length, resources: data.resources.length, embedded };
    this.log.log(`seeded ${JSON.stringify(summary)}`);
    return summary;
  }
}

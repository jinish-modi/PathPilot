import { Injectable, NotFoundException } from '@nestjs/common';
import { Requirement } from '@pathpilot/shared';
import { CanonSkill } from '../llm/payloads';
import { PrismaService } from '../prisma/prisma.service';

export interface RoleView {
  slug: string;
  title: string;
  description: string;
  skills: { slug: string; name: string; requiredLevel: number; weight: number }[];
}

@Injectable()
export class GoalsService {
  constructor(private readonly prisma: PrismaService) {}

  async listRoles(): Promise<RoleView[]> {
    const roles = await this.prisma.role.findMany({ orderBy: { title: 'asc' }, include: { skills: { include: { skill: true } } } });
    return roles.map((r) => ({
      slug: r.slug,
      title: r.title,
      description: r.description,
      skills: r.skills.map((rs) => ({ slug: rs.skill.slug, name: rs.skill.name, requiredLevel: rs.requiredLevel, weight: rs.weight })).sort((a, b) => b.weight - a.weight || a.slug.localeCompare(b.slug)),
    }));
  }

  async listSkills() {
    return this.prisma.skill.findMany({ orderBy: [{ category: 'asc' }, { name: 'asc' }], select: { slug: true, name: true, category: true } });
  }

  async canonSkills(): Promise<CanonSkill[]> {
    const rows = await this.prisma.skill.findMany({ orderBy: { slug: 'asc' } });
    return rows.map((s) => ({ slug: s.slug, name: s.name, category: s.category, aliases: s.aliases }));
  }

  async requirementsForRole(slug: string): Promise<{ role: { id: string; slug: string; title: string }; requirements: Requirement[] }> {
    const role = await this.prisma.role.findUnique({ where: { slug }, include: { skills: { include: { skill: true } } } });
    if (!role) throw new NotFoundException(`Unknown role "${slug}"`);
    return {
      role: { id: role.id, slug: role.slug, title: role.title },
      requirements: role.skills.map((rs) => ({ skillSlug: rs.skill.slug, requiredLevel: rs.requiredLevel, weight: rs.weight })),
    };
  }
}

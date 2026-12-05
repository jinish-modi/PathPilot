import { Inject, Injectable, Logger, OnApplicationBootstrap, OnModuleInit } from '@nestjs/common';
import Redis from 'ioredis';
import { HOURS_PER_LEVEL_POINT, ParsedProfile, Requirement, Roadmap, currentWeek, scoreGaps, suggestWeeks } from '@pathpilot/shared';
import { sha256 } from '../common/crypto';
import { AppConfig, CONFIG } from '../config/config';
import { GapAnalysis, GapsService, NamedGap } from '../gaps/gaps.service';
import { GoalsService } from '../goals/goals.service';
import { LlmService } from '../llm/llm.service';
import { LlmOutputError } from '../llm/types';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { Candidate, ResourcesService } from '../resources/resources.service';
import { EventsService } from './events.service';
import { QueueService } from './queue.service';

/** An error whose message is safe to show the user. Anything else becomes a generic message. */
export class PlanError extends Error {}

const MAX_GAPS_FOR_RETRIEVAL = 8;
const MAX_CANDIDATES = 40;
const GENERIC_FAIL = 'Something went wrong while building your plan. Please try again.';
const STUCK_AFTER_MS = 15 * 60_000;

interface PlanBundle {
  plan: Roadmap;
  promptVersion: string;
  repaired: boolean;
  cacheHit: boolean;
}

@Injectable()
export class GeneratorService implements OnModuleInit, OnApplicationBootstrap {
  private readonly log = new Logger(GeneratorService.name);

  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    private readonly goals: GoalsService,
    private readonly gaps: GapsService,
    private readonly resources: ResourcesService,
    private readonly events: EventsService,
    private readonly queue: QueueService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  onModuleInit() {
    this.queue.setHandler((j) => (j.kind === 'generate' ? this.generate(j.roadmapId) : this.replan(j.roadmapId)));
  }

  /** A crash mid-job must not leave a roadmap "queued" forever. */
  async onApplicationBootstrap() {
    if (!this.cfg.RUN_WORKER) return;
    try {
      await this.recoverStuck();
    } catch (e) {
      this.log.warn(`stuck-job sweep failed: ${(e as Error).message}`);
    }
  }

  async recoverStuck(now = new Date()) {
    const cutoff = new Date(now.getTime() - STUCK_AFTER_MS);
    const stuck = await this.prisma.roadmap.findMany({ where: { status: 'queued', createdAt: { lt: cutoff } }, include: { _count: { select: { phases: true } } } });
    for (const r of stuck) {
      const hasPlan = r._count.phases > 0; // a stuck re-plan keeps its old plan
      await this.prisma.roadmap.update({ where: { id: r.id }, data: { status: hasPlan ? 'ready' : 'failed', error: 'This request was interrupted. Please try again.' } });
    }
    return stuck.length;
  }

  // ---------------------------------------------------------------------------------------------- generate
  async generate(roadmapId: string): Promise<void> {
    const rm = await this.prisma.roadmap.findUnique({ where: { id: roadmapId }, select: { id: true, status: true } });
    if (!rm || rm.status !== 'queued') return; // duplicate delivery or deleted meanwhile
    try {
      await this.runGenerate(roadmapId);
    } catch (e) {
      await this.fail(roadmapId, e, false);
    }
  }

  private async runGenerate(roadmapId: string) {
    const rm = await this.prisma.roadmap.findUniqueOrThrow({ where: { id: roadmapId }, include: { profile: true, role: { include: { skills: { include: { skill: true } } } } } });
    await this.events.publish(roadmapId, { status: 'queued', stage: 'Reading your profile' });
    const profile = rm.profile.parsedJson as unknown as ParsedProfile;

    let requirements: Requirement[];
    let roleTitle: string;
    let goalKey: string;
    if (rm.role) {
      requirements = rm.role.skills.map((rs) => ({ skillSlug: rs.skill.slug, requiredLevel: rs.requiredLevel, weight: rs.weight }));
      roleTitle = rm.role.title;
      goalKey = `role:${rm.role.slug}`;
    } else {
      const goal = (rm.customGoal ?? '').trim();
      await this.events.publish(roadmapId, { status: 'queued', stage: 'Mapping your goal to skills' });
      const proposed = await this.llm.proposeCustomSkills(goal, await this.goals.canonSkills(), roadmapId);
      requirements = proposed.skills.map((s) => ({ skillSlug: s.slug, requiredLevel: s.requiredLevel, weight: s.weight }));
      roleTitle = goal;
      goalKey = `custom:${goal.toLowerCase().replace(/\s+/g, ' ')}`;
    }

    await this.events.publish(roadmapId, { status: 'queued', stage: 'Scoring your skill gaps' });
    const analysis = await this.gaps.analyse(profile, requirements);
    if (!analysis.gaps.length) throw new PlanError('You already meet every requirement for this goal. Try a more senior role or a custom goal.');
    const totalWeeks = suggestWeeks(analysis.gaps, rm.hoursPerWeek);

    const skillsHash = sha256(profile.skills.map((s) => `${s.slug}:${s.level}`).sort().join(','));
    const cacheKey = `plan:${sha256([rm.profile.cvHash, skillsHash, goalKey, rm.hoursPerWeek, totalWeeks].join('|'))}`;

    let bundle = await this.readCache(cacheKey);
    if (bundle) {
      bundle.plan = await this.dropDeadResources(bundle.plan);
    } else {
      const candidates = await this.retrieve(analysis.gaps, roleTitle, new Set(), roadmapId);
      await this.events.publish(roadmapId, { status: 'queued', stage: 'Writing your plan' });
      const out = await this.llm.planRoadmap({
        roadmapId,
        roleTitle,
        hoursPerWeek: rm.hoursPerWeek,
        totalWeeks,
        gaps: analysis.gaps.map((g) => ({ slug: g.skillSlug, name: g.skillName, have: g.have, need: g.need, weight: g.weight })),
        candidates: candidates.map((c) => ({ id: c.id, title: c.title, skill: c.forSkill, level: c.level, hours: c.estHours })),
        profile,
        candidateIds: new Set(candidates.map((c) => c.id)),
        ...this.promptTexts(profile, roleTitle, requirements, analysis, candidates),
      });
      bundle = { plan: out.roadmap, promptVersion: out.promptVersion, repaired: out.repaired, cacheHit: false };
      await this.redis.set(cacheKey, JSON.stringify({ plan: bundle.plan, promptVersion: bundle.promptVersion, repaired: bundle.repaired }), 'EX', this.cfg.PLAN_CACHE_TTL_SECONDS);
    }

    await this.events.publish(roadmapId, { status: 'queued', stage: 'Saving your roadmap' });
    await this.persistNew(roadmapId, bundle, analysis);
    await this.events.publish(roadmapId, { status: 'ready' });
  }

  // ---------------------------------------------------------------------------------------------- replan
  async replan(roadmapId: string): Promise<void> {
    const rm = await this.prisma.roadmap.findUnique({ where: { id: roadmapId }, select: { id: true, status: true } });
    if (!rm || rm.status !== 'queued') return;
    try {
      await this.runReplan(roadmapId);
    } catch (e) {
      await this.fail(roadmapId, e, true);
    }
  }

  private async runReplan(roadmapId: string) {
    const rm = await this.prisma.roadmap.findUniqueOrThrow({
      where: { id: roadmapId },
      include: { profile: true, role: true, gapItems: { include: { skill: true } }, phases: { include: { tasks: { include: { resource: true } } }, orderBy: { order: 'asc' } } },
    });
    await this.events.publish(roadmapId, { status: 'queued', stage: 'Checking your progress' });
    const roleTitle = rm.role?.title ?? rm.customGoal ?? 'your goal';
    const profile = rm.profile.parsedJson as unknown as ParsedProfile;
    const allTasks = rm.phases.flatMap((p) => p.tasks);
    const done = allTasks.filter((t) => t.doneAt);

    // Credit finished work: hours spent on a resource count toward the gap skills it covers.
    const hoursBySkill = new Map<string, number>();
    const hoursByResource = new Map<string, number>();
    const gapSkillIds = new Set(rm.gapItems.map((g) => g.skillId));
    for (const t of done) {
      if (!t.resource) continue;
      hoursByResource.set(t.resource.id, (hoursByResource.get(t.resource.id) ?? 0) + t.estHours);
      const covered = t.resource.skillIds.filter((id) => gapSkillIds.has(id));
      for (const id of covered) hoursBySkill.set(id, (hoursBySkill.get(id) ?? 0) + t.estHours / covered.length);
    }
    const levels: Record<string, number> = {};
    const adjusted: NamedGap[] = rm.gapItems.map((g) => {
      const bonus = Math.floor((hoursBySkill.get(g.skillId) ?? 0) / HOURS_PER_LEVEL_POINT);
      const have = Math.min(g.need, g.have + bonus);
      levels[g.skill.slug] = have;
      return { skillSlug: g.skill.slug, skillName: g.skill.name, have, need: g.need, weight: g.weight, priority: g.weight * Math.max(0, g.need - have), evidence: g.note };
    });
    const scored = scoreGaps(levels, adjusted.map((g) => ({ skillSlug: g.skillSlug, requiredLevel: g.need, weight: g.weight })));
    const bySlug = new Map(adjusted.map((g) => [g.skillSlug, g]));
    const remaining = scored.gaps.map((g) => bySlug.get(g.skillSlug)!).map((g) => ({ ...g }));
    if (!remaining.length) throw new PlanError("You've covered every gap in this plan. There is nothing left to re-plan.");

    const now = new Date();
    const cw = currentWeek(rm.startDate, now, rm.totalWeeks ?? 8);
    const n = suggestWeeks(scored.gaps, rm.hoursPerWeek);
    const excluded = new Set<string>();
    for (const [rid, h] of hoursByResource) {
      const res = allTasks.find((t) => t.resource?.id === rid)?.resource;
      if (res && h >= res.estHours * 0.8) excluded.add(rid);
    }
    const analysis: GapAnalysis = { readiness: scored.readiness, gaps: remaining, items: adjusted };
    const candidates = await this.retrieve(remaining, roleTitle, excluded, roadmapId);
    const requirements: Requirement[] = adjusted.map((g) => ({ skillSlug: g.skillSlug, requiredLevel: g.need, weight: g.weight }));

    await this.events.publish(roadmapId, { status: 'queued', stage: 'Rewriting the rest of your plan' });
    const out = await this.llm.planRoadmap({
      roadmapId,
      roleTitle,
      hoursPerWeek: rm.hoursPerWeek,
      totalWeeks: n,
      gaps: remaining.map((g) => ({ slug: g.skillSlug, name: g.skillName, have: g.have, need: g.need, weight: g.weight })),
      candidates: candidates.map((c) => ({ id: c.id, title: c.title, skill: c.forSkill, level: c.level, hours: c.estHours })),
      profile,
      candidateIds: new Set(candidates.map((c) => c.id)),
      replan: { doneText: done.slice(0, 40).map((t) => `- finished: ${t.title} (${t.estHours}h)`).join('\n') || '- nothing finished yet' },
      ...this.promptTexts(profile, roleTitle, requirements, analysis, candidates),
    });

    const base = cw - 1; // new plan's week 1 = this week
    const skillRows = await this.prisma.skill.findMany({ where: { slug: { in: adjusted.map((g) => g.skillSlug) } } });
    const skillId = new Map(skillRows.map((s) => [s.slug, s.id]));
    const maxOrder = Math.max(0, ...rm.phases.map((p) => p.order));

    await this.prisma.$transaction(async (tx) => {
      await tx.task.deleteMany({ where: { phase: { roadmapId }, doneAt: null } });
      await tx.phase.deleteMany({ where: { roadmapId, tasks: { none: {} } } });
      await this.createPhases(tx, roadmapId, out.roadmap, maxOrder, base);
      await tx.gapItem.deleteMany({ where: { roadmapId } });
      await tx.gapItem.createMany({ data: adjusted.map((g) => ({ roadmapId, skillId: skillId.get(g.skillSlug)!, have: g.have, need: g.need, weight: g.weight, note: g.evidence })) });
      await tx.roadmap.update({
        where: { id: roadmapId },
        data: { status: 'ready', error: null, version: { increment: 1 }, totalWeeks: base + out.roadmap.totalWeeks, readiness: scored.readiness, summary: out.roadmap.summary, promptVersion: out.promptVersion, repaired: out.repaired },
      });
      await tx.progressEvent.create({ data: { userId: rm.userId, type: 'replan' } });
    });
    await this.events.publish(roadmapId, { status: 'ready' });
  }

  // ---------------------------------------------------------------------------------------------- shared helpers
  private async fail(roadmapId: string, e: unknown, restore: boolean) {
    const safe = e instanceof PlanError ? e.message : e instanceof LlmOutputError ? "We couldn't produce a valid plan this time. Please try again." : GENERIC_FAIL;
    this.log.error(`roadmap ${roadmapId} ${restore ? 'replan' : 'generation'} failed: ${(e as Error).message}${e instanceof LlmOutputError ? ` [${e.details.slice(0, 5).join(' | ')}]` : ''}`);
    // A failed re-plan leaves the previous plan intact and usable.
    const status = restore ? 'ready' : 'failed';
    const row = await this.prisma.roadmap.findUnique({ where: { id: roadmapId }, select: { userId: true, createdAt: true } });
    await this.prisma.roadmap.updateMany({ where: { id: roadmapId }, data: { status, error: safe } });
    // A failure isn't the user's fault: give back the daily quota they spent on it.
    if (row) await this.refund(row.userId, restore ? new Date() : row.createdAt); // a re-plan took today's quota, a first generation took the creation day's
    await this.events.publish(roadmapId, { status, error: safe }).catch(() => undefined);
  }

  private async refund(userId: string, createdAt: Date) {
    const key = `rl:roadmap:${userId}:${createdAt.toISOString().slice(0, 10)}`;
    try {
      const left = await this.redis.decr(key);
      if (left < 0) await this.redis.set(key, 0, 'KEEPTTL');
    } catch {
      /* quota bookkeeping must never mask the real failure */
    }
  }

  private async readCache(key: string): Promise<PlanBundle | null> {
    const raw = await this.redis.get(key);
    if (!raw) return null;
    try {
      const v = JSON.parse(raw) as { plan: Roadmap; promptVersion: string; repaired: boolean };
      return { ...v, cacheHit: true };
    } catch {
      return null;
    }
  }

  /** A cached plan may predate a link-check run; make sure it never points at a dead or removed resource. */
  private async dropDeadResources(plan: Roadmap): Promise<Roadmap> {
    const ids = [...new Set(plan.phases.flatMap((p) => p.weeks.flatMap((w) => w.tasks.map((t) => t.resourceId))).filter((x): x is string => Boolean(x)))];
    if (!ids.length) return plan;
    const ok = new Set((await this.prisma.resource.findMany({ where: { id: { in: ids }, linkOk: true }, select: { id: true } })).map((r) => r.id));
    return { ...plan, phases: plan.phases.map((p) => ({ ...p, weeks: p.weeks.map((w) => ({ ...w, tasks: w.tasks.map((t) => (t.resourceId && !ok.has(t.resourceId) ? { ...t, resourceId: null } : t)) })) })) };
  }

  /** Step 3 of the pipeline: filtered vector search per gap skill, top 5 each, ~30-40 candidates in total. */
  async retrieve(gaps: NamedGap[], roleTitle: string, exclude: Set<string>, _roadmapId?: string): Promise<Candidate[]> {
    const top = gaps.slice(0, MAX_GAPS_FOR_RETRIEVAL);
    const skillRows = await this.prisma.skill.findMany({ where: { slug: { in: top.map((g) => g.skillSlug) } } });
    const bySlug = new Map(skillRows.map((s) => [s.slug, s]));
    const found = new Map<string, Candidate>();
    for (const g of top) {
      const skill = bySlug.get(g.skillSlug);
      if (!skill) continue;
      const lim = 5 + exclude.size; // over-fetch so exclusions don't starve a skill
      let hits = await this.resources.searchForSkill(skill, { minLevel: Math.max(1, g.have), maxLevel: g.need, limit: lim, roleTitle });
      hits = hits.filter((h) => !exclude.has(h.id));
      if (!hits.length) hits = (await this.resources.searchForSkill(skill, { minLevel: 1, maxLevel: 3, limit: lim, roleTitle })).filter((h) => !exclude.has(h.id));
      for (const h of hits.slice(0, 5)) if (!found.has(h.id)) found.set(h.id, h);
    }
    return [...found.values()].sort((a, b) => a.distance - b.distance).slice(0, MAX_CANDIDATES);
  }

  private promptTexts(profile: ParsedProfile, roleTitle: string, reqs: Requirement[], analysis: GapAnalysis, candidates: Candidate[]) {
    // The person's name and contact details are deliberately not sent.
    const profileJson = JSON.stringify({
      currentRole: profile.currentRole,
      yearsExperience: profile.yearsExperience,
      roles: profile.roles.slice(0, 6),
      skills: profile.skills.map((s) => ({ slug: s.slug, level: s.level, evidence: s.evidence.slice(0, 160) })),
    });
    return {
      profileJson,
      rolesGoalText: `${roleTitle}\nRequired skills: ${reqs.map((r) => `${r.skillSlug} (level ${r.requiredLevel}, weight ${r.weight})`).join(', ')}`,
      gapsText: analysis.gaps.map((g) => `${g.skillSlug} | ${g.skillName} | have ${g.have} need ${g.need} | priority ${g.priority.toFixed(1)}`).join('\n'),
      resourcesText: candidates.map((c) => `${c.id} | ${c.title} | ${c.forSkill} | level ${c.level} | ${c.estHours}h`).join('\n') || '(no resources available: set resourceId to null for every task)',
    };
  }

  private async persistNew(roadmapId: string, b: PlanBundle, analysis: GapAnalysis) {
    const skillRows = await this.prisma.skill.findMany({ where: { slug: { in: analysis.items.map((g) => g.skillSlug) } } });
    const skillId = new Map(skillRows.map((s) => [s.slug, s.id]));
    await this.prisma.$transaction(async (tx) => {
      await tx.gapItem.deleteMany({ where: { roadmapId } });
      await tx.gapItem.createMany({ data: analysis.items.map((g) => ({ roadmapId, skillId: skillId.get(g.skillSlug)!, have: g.have, need: g.need, weight: g.weight, note: g.evidence })) });
      await this.createPhases(tx, roadmapId, b.plan, 0, 0);
      await tx.roadmap.update({
        where: { id: roadmapId },
        data: { status: 'ready', error: null, totalWeeks: b.plan.totalWeeks, readiness: analysis.readiness, summary: b.plan.summary, promptVersion: b.promptVersion, cacheHit: b.cacheHit, repaired: b.repaired, startDate: new Date() },
      });
    });
  }

  private async createPhases(tx: Parameters<Parameters<PrismaService['$transaction']>[0]>[0], roadmapId: string, plan: Roadmap, orderBase: number, weekOffset: number) {
    for (const [pi, p] of plan.phases.entries()) {
      await tx.phase.create({
        data: {
          roadmapId,
          order: orderBase + pi + 1,
          title: p.title,
          goal: p.goal,
          projectTitle: p.project.title,
          projectBrief: p.project.brief,
          projectAcceptance: p.project.acceptance,
          tasks: {
            create: p.weeks.flatMap((w) =>
              w.tasks.map((t, ti) => ({ week: w.week + weekOffset, order: ti + 1, title: t.title, why: t.why, estHours: t.estHours, resourceId: t.resourceId })),
            ),
          },
        },
      });
    }
  }
}

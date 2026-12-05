import { ConflictException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import Redis from 'ioredis';
import { Observable } from 'rxjs';
import { CreateRoadmapBody, currentWeek, weeksBehind } from '@pathpilot/shared';
import { z } from 'zod';
import { sha256 } from '../common/crypto';
import { tooMany } from '../common/http';
import { AppConfig, CONFIG } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { EventsService, RoadmapEvent } from './events.service';
import { QueueService } from './queue.service';

export interface TaskView {
  id: string;
  week: number;
  order: number;
  title: string;
  why: string;
  estHours: number;
  done: boolean;
  doneAt: Date | null;
  resource: { id: string; title: string; url: string; provider: string; type: string; level: number; estHours: number; free: boolean } | null;
}

export function progressOf(tasks: { doneAt: Date | null }[]) {
  const done = tasks.filter((t) => t.doneAt).length;
  return { done, total: tasks.length, percent: tasks.length ? Math.round((done / tasks.length) * 100) : 0 };
}

@Injectable()
export class RoadmapsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly queue: QueueService,
    private readonly events: EventsService,
    @Inject(REDIS) private readonly redis: Redis,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  async create(userId: string, body: z.infer<typeof CreateRoadmapBody>) {
    const profile = await this.prisma.profile.findFirst({ where: { id: body.profileId, userId }, select: { id: true } });
    if (!profile) throw new NotFoundException('Profile not found');

    let roleId: string | null = null;
    if (body.roleSlug) {
      const role = await this.prisma.role.findUnique({ where: { slug: body.roleSlug }, select: { id: true } });
      if (!role) throw new NotFoundException(`Unknown role "${body.roleSlug}"`);
      roleId = role.id;
    }
    const customGoal = body.customGoal?.trim().replace(/\s+/g, ' ') || null;

    // The same request again within 10 minutes returns the job already running: no extra cost, no extra quota.
    const findDup = () =>
      this.prisma.roadmap.findFirst({
        where: { userId, profileId: profile.id, roleId, customGoal, hoursPerWeek: body.hoursPerWeek, status: 'queued', createdAt: { gt: new Date(Date.now() - 10 * 60_000) } },
        orderBy: { createdAt: 'desc' },
      });
    const dupResult = (d: { id: string; status: string }) => ({ id: d.id, jobId: `gen-${d.id}`, status: d.status, duplicate: true });
    const first = await findDup();
    if (first) return dupResult(first);

    // Two identical requests at the same instant would both pass the check above, so creation runs under a short mutex.
    const lockKey = `lock:roadmap:${sha256([userId, profile.id, roleId ?? '', customGoal ?? '', body.hoursPerWeek].join('|'))}`;
    const token = randomUUID();
    await this.acquire(lockKey, token);
    try {
      const again = await findDup(); // the request that held the lock may just have created it
      if (again) return dupResult(again);
      await this.takeQuota(userId);
      try {
        const rm = await this.prisma.roadmap.create({ data: { userId, profileId: profile.id, roleId, customGoal, hoursPerWeek: body.hoursPerWeek } });
        await this.queue.enqueue({ roadmapId: rm.id, kind: 'generate' }, `gen-${rm.id}`).catch(async (e) => {
          await this.prisma.roadmap.delete({ where: { id: rm.id } });
          throw e;
        });
        return { id: rm.id, jobId: `gen-${rm.id}`, status: rm.status, duplicate: false };
      } catch (e) {
        await this.redis.decr(this.quotaKey(userId)).catch(() => undefined); // don't charge the user for our failure
        throw e;
      }
    } finally {
      await this.release(lockKey, token);
    }
  }

  private async acquire(key: string, token: string) {
    for (let i = 0; i < 50; i++) {
      if (await this.redis.set(key, token, 'PX', 10_000, 'NX')) return;
      await new Promise((r) => setTimeout(r, 100));
    }
    throw new ConflictException('This request is already being processed. Please wait a moment.');
  }

  private async release(key: string, token: string) {
    // compare-and-delete so we never release a lock that expired and was taken by someone else
    await this.redis.eval("if redis.call('get', KEYS[1]) == ARGV[1] then return redis.call('del', KEYS[1]) else return 0 end", 1, key, token).catch(() => undefined);
  }

  async replan(userId: string, id: string) {
    const rm = await this.owned(userId, id);
    if (rm.status === 'queued') return { id, jobId: null, status: 'queued', duplicate: true };
    if (rm.status !== 'ready') throw new ConflictException('Only a finished roadmap can be re-planned.');
    await this.takeQuota(userId);
    // Flip the status first so a double-click can't enqueue twice.
    const flipped = await this.prisma.roadmap.updateMany({ where: { id, status: 'ready' }, data: { status: 'queued', error: null } });
    if (flipped.count === 0) return { id, jobId: null, status: 'queued', duplicate: true };
    // Unique per attempt: BullMQ ignores a job whose id it has already seen, and a failed re-plan doesn't bump the version.
    const jobId = `replan-${id}-${randomUUID()}`;
    try {
      await this.queue.enqueue({ roadmapId: id, kind: 'replan' }, jobId);
    } catch (e) {
      await this.prisma.roadmap.update({ where: { id }, data: { status: 'ready' } });
      await this.redis.decr(this.quotaKey(userId)).catch(() => undefined);
      throw e;
    }
    return { id, jobId, status: 'queued', duplicate: false };
  }

  async list(userId: string) {
    const rows = await this.prisma.roadmap.findMany({
      where: { userId },
      orderBy: { createdAt: 'desc' },
      take: 20,
      include: { role: true, phases: { include: { tasks: { select: { doneAt: true } } } } },
    });
    return rows.map((r) => ({
      id: r.id,
      status: r.status,
      roleTitle: r.role?.title ?? r.customGoal,
      hoursPerWeek: r.hoursPerWeek,
      totalWeeks: r.totalWeeks,
      readiness: r.readiness,
      createdAt: r.createdAt,
      progress: progressOf(r.phases.flatMap((p) => p.tasks)),
    }));
  }

  async view(userId: string, id: string, now = new Date()) {
    const rm = await this.prisma.roadmap.findFirst({
      where: { id, userId },
      include: {
        role: true,
        gapItems: { include: { skill: true } },
        phases: { orderBy: { order: 'asc' }, include: { tasks: { orderBy: [{ week: 'asc' }, { order: 'asc' }], include: { resource: true } } } },
      },
    });
    if (!rm) throw new NotFoundException('Roadmap not found');
    const allTasks = rm.phases.flatMap((p) => p.tasks);
    const weekDone: Record<number, { done: number; total: number }> = {};
    for (const t of allTasks) {
      const w = (weekDone[t.week] ??= { done: 0, total: 0 });
      w.total++;
      if (t.doneAt) w.done++;
    }
    const ready = rm.status === 'ready' && rm.totalWeeks != null;
    const cw = ready ? currentWeek(rm.startDate, now, rm.totalWeeks!) : null;
    const stage = rm.status === 'queued' ? await this.events.stage(id) : null;
    return {
      id: rm.id,
      profileId: rm.profileId,
      status: rm.status,
      stage,
      error: rm.error,
      roleSlug: rm.role?.slug ?? null,
      roleTitle: rm.role?.title ?? rm.customGoal,
      customGoal: rm.customGoal,
      hoursPerWeek: rm.hoursPerWeek,
      totalWeeks: rm.totalWeeks,
      readiness: rm.readiness,
      summary: rm.summary,
      version: rm.version,
      startDate: rm.startDate,
      promptVersion: rm.promptVersion,
      cacheHit: rm.cacheHit,
      currentWeek: cw,
      weeksBehind: ready ? weeksBehind({ startDate: rm.startDate, now, totalWeeks: rm.totalWeeks!, weekDone }) : 0,
      progress: progressOf(allTasks),
      gaps: rm.gapItems
        .map((g) => ({ skillSlug: g.skill.slug, skillName: g.skill.name, have: g.have, need: g.need, weight: g.weight, evidence: g.note }))
        .sort((a, b) => b.weight * (b.need - b.have) - a.weight * (a.need - a.have) || a.skillSlug.localeCompare(b.skillSlug)),
      phases: rm.phases.map((p) => ({
        id: p.id,
        order: p.order,
        title: p.title,
        goal: p.goal,
        project: { title: p.projectTitle, brief: p.projectBrief, acceptance: (p.projectAcceptance as string[]) ?? [] },
        tasks: p.tasks.map(
          (t): TaskView => ({
            id: t.id, week: t.week, order: t.order, title: t.title, why: t.why, estHours: t.estHours, done: Boolean(t.doneAt), doneAt: t.doneAt,
            resource: t.resource && { id: t.resource.id, title: t.resource.title, url: t.resource.url, provider: t.resource.provider, type: t.resource.type, level: t.resource.level, estHours: t.resource.estHours, free: t.resource.free },
          }),
        ),
      })),
    };
  }

  /** Server-sent events: current state immediately, then each change until the roadmap is ready or failed. */
  async stream(userId: string, id: string): Promise<Observable<{ data: RoadmapEvent }>> {
    const rm = await this.owned(userId, id);
    return new Observable((sub) => {
      let closer: { close: () => void } | undefined;
      let closed = false;
      const finish = () => {
        if (closed) return;
        closed = true;
        clearInterval(beat);
        closer?.close();
        sub.complete();
      };
      const push = (e: RoadmapEvent) => {
        if (closed) return;
        sub.next({ data: e });
        if (e.status !== 'queued') finish();
      };
      const beat = setInterval(() => !closed && sub.next({ data: { status: 'queued' } }), 15_000);
      (async () => {
        closer = await this.events.subscribe(id, push);
        if (closed) return closer.close();
        // Re-read after subscribing so an event between the first read and the subscription can't be missed.
        const fresh = await this.prisma.roadmap.findUnique({ where: { id }, select: { status: true, error: true } });
        const stage = await this.events.stage(id);
        push({ status: (fresh?.status ?? rm.status) as RoadmapEvent['status'], error: fresh?.error ?? null, stage: stage ?? undefined });
      })().catch((e) => sub.error(e));
      return finish;
    });
  }

  async owned(userId: string, id: string) {
    const rm = await this.prisma.roadmap.findFirst({ where: { id, userId } });
    if (!rm) throw new NotFoundException('Roadmap not found');
    return rm;
  }

  private quotaKey(userId: string) {
    return `rl:roadmap:${userId}:${new Date().toISOString().slice(0, 10)}`;
  }

  /** 5 roadmaps (including re-plans) per user per UTC day. */
  private async takeQuota(userId: string) {
    const key = this.quotaKey(userId);
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 26 * 3600);
    if (n > this.cfg.ROADMAPS_PER_DAY) {
      await this.redis.decr(key);
      throw tooMany(`You can generate ${this.cfg.ROADMAPS_PER_DAY} roadmaps a day. Try again tomorrow.`);
    }
  }
}

import { BadRequestException, Injectable } from '@nestjs/common';
import { computeStreak, currentWeek, weeksBehind } from '@pathpilot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { progressOf } from '../roadmaps/roadmaps.service';

export function isValidTimeZone(tz: string): boolean {
  try {
    new Intl.DateTimeFormat('en-US', { timeZone: tz });
    return true;
  } catch {
    return false;
  }
}

@Injectable()
export class MeService {
  constructor(private readonly prisma: PrismaService) {}

  async get(userId: string, isAdmin: boolean) {
    const u = await this.prisma.user.findUniqueOrThrow({ where: { id: userId } });
    return { id: u.id, email: u.email, name: u.name, timezone: u.timezone, nudgeOptIn: u.nudgeOptIn, isAdmin };
  }

  async patch(userId: string, isAdmin: boolean, body: { name?: string | null; timezone?: string; nudgeOptIn?: boolean }) {
    if (body.timezone !== undefined && !isValidTimeZone(body.timezone)) throw new BadRequestException('Unknown timezone');
    await this.prisma.user.update({ where: { id: userId }, data: { ...(body.name !== undefined ? { name: body.name?.trim() || null } : {}), ...(body.timezone !== undefined ? { timezone: body.timezone } : {}), ...(body.nudgeOptIn !== undefined ? { nudgeOptIn: body.nudgeOptIn } : {}) } });
    return this.get(userId, isAdmin);
  }

  /** Percent done, streak and this week's tasks for the newest finished roadmap. */
  async progress(userId: string, timezone: string, now = new Date()) {
    const rm = await this.prisma.roadmap.findFirst({
      where: { userId, status: 'ready' },
      orderBy: { createdAt: 'desc' },
      include: { role: true, phases: { include: { tasks: { include: { resource: true }, orderBy: [{ week: 'asc' }, { order: 'asc' }] } } } },
    });
    const doneDates = await this.prisma.task.findMany({ where: { doneAt: { not: null }, phase: { roadmap: { userId } } }, select: { doneAt: true } });
    const streak = computeStreak(doneDates.map((d) => d.doneAt!), now, timezone);
    if (!rm || rm.totalWeeks == null) return { roadmapId: null, roleTitle: null, percent: 0, done: 0, total: 0, streak, currentWeek: null, totalWeeks: null, weeksBehind: 0, thisWeek: [] };

    const tasks = rm.phases.flatMap((p) => p.tasks);
    const weekDone: Record<number, { done: number; total: number }> = {};
    for (const t of tasks) {
      const w = (weekDone[t.week] ??= { done: 0, total: 0 });
      w.total++;
      if (t.doneAt) w.done++;
    }
    const cw = currentWeek(rm.startDate, now, rm.totalWeeks);
    return {
      roadmapId: rm.id,
      roleTitle: rm.role?.title ?? rm.customGoal,
      ...progressOf(tasks),
      streak,
      currentWeek: cw,
      totalWeeks: rm.totalWeeks,
      weeksBehind: weeksBehind({ startDate: rm.startDate, now, totalWeeks: rm.totalWeeks, weekDone }),
      thisWeek: tasks.filter((t) => t.week === cw).map((t) => ({ id: t.id, title: t.title, estHours: t.estHours, done: Boolean(t.doneAt), resourceUrl: t.resource?.url ?? null, resourceTitle: t.resource?.title ?? null })),
    };
  }

  /** "Delete my data": CV text, parsed profiles, roadmaps (and their phases, tasks, gaps) and progress. The account stays. */
  async deleteData(userId: string) {
    const [events, roadmaps, profiles, suggestions] = await this.prisma.$transaction([
      this.prisma.progressEvent.deleteMany({ where: { userId } }),
      this.prisma.roadmap.deleteMany({ where: { userId } }),
      this.prisma.profile.deleteMany({ where: { userId } }),
      this.prisma.resourceSuggestion.deleteMany({ where: { userId } }),
    ]);
    return { deleted: { progressEvents: events.count, roadmaps: roadmaps.count, profiles: profiles.count, suggestions: suggestions.count } };
  }

  async deleteAccount(userId: string) {
    await this.prisma.user.delete({ where: { id: userId } }); // cascades to everything the user owns
    return { deleted: true };
  }
}

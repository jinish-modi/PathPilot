import { Inject, Injectable, Logger } from '@nestjs/common';
import { buildNudgeEmail, computeStreak, currentWeek } from '@pathpilot/shared';
import { AppConfig, CONFIG } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { EmailService } from './email.service';

const MIN_GAP_MS = 5 * 24 * 3600_000; // never nudge the same person twice in a week

@Injectable()
export class NudgeService {
  private readonly log = new Logger(NudgeService.name);
  constructor(private readonly prisma: PrismaService, private readonly email: EmailService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  /** Send this week's nudge to every opted-in user with an unfinished roadmap. Production runs the equivalent in the weekly-nudge Lambda. */
  async run(now = new Date()): Promise<{ sent: number; skipped: number; failed: number }> {
    const users = await this.prisma.user.findMany({
      where: { nudgeOptIn: true, roadmaps: { some: { status: 'ready' } }, NOT: { email: { endsWith: '@users.invalid' } } },
      select: { id: true, email: true, name: true, timezone: true, lastNudgedAt: true },
    });
    let sent = 0, skipped = 0, failed = 0;
    for (const u of users) {
      if (u.lastNudgedAt && now.getTime() - u.lastNudgedAt.getTime() < MIN_GAP_MS) { skipped++; continue; }
      try {
        const rm = await this.prisma.roadmap.findFirst({
          where: { userId: u.id, status: 'ready' },
          orderBy: { createdAt: 'desc' },
          include: { role: true, phases: { include: { tasks: { include: { resource: true }, orderBy: [{ week: 'asc' }, { order: 'asc' }] } } } },
        });
        if (!rm || rm.totalWeeks == null) { skipped++; continue; }
        const tasks = rm.phases.flatMap((p) => p.tasks);
        if (tasks.length && tasks.every((t) => t.doneAt)) { skipped++; continue; }
        const week = currentWeek(rm.startDate, now, rm.totalWeeks);
        const open = tasks.filter((t) => t.week === week && !t.doneAt);
        const doneDates = tasks.filter((t) => t.doneAt).map((t) => t.doneAt!);
        const mail = buildNudgeEmail({
          name: u.name, roleTitle: rm.role?.title ?? rm.customGoal ?? 'your', week, totalWeeks: rm.totalWeeks, appUrl: this.cfg.APP_URL, roadmapId: rm.id,
          streak: computeStreak(doneDates, now, u.timezone),
          tasks: open.map((t) => ({ title: t.title, estHours: t.estHours, resourceTitle: t.resource?.title, resourceUrl: t.resource?.url })),
        });
        await this.email.send({ to: u.email, ...mail });
        await this.prisma.user.update({ where: { id: u.id }, data: { lastNudgedAt: now } });
        sent++;
      } catch (e) {
        failed++;
        this.log.error(`nudge failed for user ${u.id}: ${(e as Error).message}`);
      }
    }
    return { sent, skipped, failed };
  }
}

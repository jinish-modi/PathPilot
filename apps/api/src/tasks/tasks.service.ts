import { Injectable, NotFoundException } from '@nestjs/common';
import { computeStreak } from '@pathpilot/shared';
import { PrismaService } from '../prisma/prisma.service';
import { progressOf } from '../roadmaps/roadmaps.service';

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  /** Mark done/undone. Idempotent: repeating the same call changes nothing and records no extra event. */
  async setDone(userId: string, taskId: string, done: boolean, timezone: string) {
    const task = await this.prisma.task.findFirst({ where: { id: taskId, phase: { roadmap: { userId } } }, include: { phase: { select: { roadmapId: true } } } });
    if (!task) throw new NotFoundException('Task not found'); // same answer for "doesn't exist" and "not yours"

    if (done) {
      const r = await this.prisma.task.updateMany({ where: { id: taskId, doneAt: null }, data: { doneAt: new Date() } });
      if (r.count) await this.prisma.progressEvent.create({ data: { userId, taskId, type: 'task_done' } });
    } else {
      const r = await this.prisma.task.updateMany({ where: { id: taskId, doneAt: { not: null } }, data: { doneAt: null } });
      if (r.count) await this.prisma.progressEvent.create({ data: { userId, taskId, type: 'task_undone' } });
    }

    const fresh = await this.prisma.task.findUniqueOrThrow({ where: { id: taskId } });
    const all = await this.prisma.task.findMany({ where: { phase: { roadmapId: task.phase.roadmapId } }, select: { doneAt: true } });
    const doneDates = await this.prisma.task.findMany({ where: { doneAt: { not: null }, phase: { roadmap: { userId } } }, select: { doneAt: true } });
    return {
      id: fresh.id,
      done: Boolean(fresh.doneAt),
      doneAt: fresh.doneAt,
      roadmapId: task.phase.roadmapId,
      progress: progressOf(all),
      streak: computeStreak(doneDates.map((d) => d.doneAt!), new Date(), timezone),
    };
  }
}

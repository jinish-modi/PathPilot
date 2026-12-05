import { Controller, Get, Query } from '@nestjs/common';
import { z } from 'zod';
import { AdminOnly } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { PrismaService } from '../prisma/prisma.service';

const Q = z.object({ days: z.coerce.number().int().min(1).max(90).default(7) });

@Controller('admin')
export class AdminController {
  constructor(private readonly prisma: PrismaService) {}

  /** Cost, latency and error numbers for the small admin page. Token counts only; no prompts or CV text are ever stored. */
  @AdminOnly()
  @Get('llm-stats')
  async stats(@Query(new ZodPipe(Q)) q: z.infer<typeof Q>) {
    const since = new Date(Date.now() - q.days * 86_400_000);
    const rows = await this.prisma.llmCall.findMany({ where: { createdAt: { gte: since } }, select: { purpose: true, model: true, costUsd: true, latencyMs: true, ok: true, inputTokens: true, outputTokens: true, cacheReadTokens: true, roadmapId: true } });
    const sum = (a: number[]) => a.reduce((s, x) => s + x, 0);
    const p95 = (a: number[]) => (a.length ? [...a].sort((x, y) => x - y)[Math.min(a.length - 1, Math.ceil(a.length * 0.95) - 1)] : 0);
    const groups = new Map<string, typeof rows>();
    for (const r of rows) groups.set(r.purpose, [...(groups.get(r.purpose) ?? []), r]);
    const byPurpose = [...groups.entries()].map(([purpose, rs]) => ({
      purpose,
      calls: rs.length,
      errors: rs.filter((r) => !r.ok).length,
      costUsd: round(sum(rs.map((r) => r.costUsd))),
      avgLatencyMs: Math.round(sum(rs.map((r) => r.latencyMs)) / rs.length),
      p95LatencyMs: p95(rs.map((r) => r.latencyMs)),
      inputTokens: sum(rs.map((r) => r.inputTokens)),
      outputTokens: sum(rs.map((r) => r.outputTokens)),
      cacheReadTokens: sum(rs.map((r) => r.cacheReadTokens)),
    }));
    const perRoadmap = new Map<string, number>();
    for (const r of rows) if (r.roadmapId) perRoadmap.set(r.roadmapId, (perRoadmap.get(r.roadmapId) ?? 0) + r.costUsd);
    const costs = [...perRoadmap.values()];
    return {
      days: q.days,
      totals: { calls: rows.length, errors: rows.filter((r) => !r.ok).length, costUsd: round(sum(rows.map((r) => r.costUsd))) },
      costPerRoadmap: { count: costs.length, avgUsd: costs.length ? round(sum(costs) / costs.length) : 0, maxUsd: costs.length ? round(Math.max(...costs)) : 0 },
      byPurpose,
    };
  }
}
const round = (n: number) => Math.round(n * 1e6) / 1e6;

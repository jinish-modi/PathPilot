import { Injectable, Logger } from '@nestjs/common';
import { checkUrlWithRetry } from '@pathpilot/shared';
import { PrismaService } from '../prisma/prisma.service';

@Injectable()
export class LinkCheckService {
  private readonly log = new Logger(LinkCheckService.name);
  constructor(private readonly prisma: PrismaService) {}

  /** Check every resource URL and set link_ok. A recovered link is switched back on, so one outage is never permanent. */
  async run(opts: { concurrency?: number; check?: typeof checkUrlWithRetry } = {}): Promise<{ checked: number; broken: string[] }> {
    const check = opts.check ?? checkUrlWithRetry;
    const rows = await this.prisma.resource.findMany({ select: { id: true, url: true, linkOk: true } });
    const broken: string[] = [];
    let i = 0;
    const worker = async () => {
      while (i < rows.length) {
        const r = rows[i++];
        const res = await check(r.url);
        if (!res.ok) broken.push(r.url);
        await this.prisma.resource.update({ where: { id: r.id }, data: { linkOk: res.ok, lastCheckedAt: new Date() } });
      }
    };
    await Promise.all(Array.from({ length: opts.concurrency ?? 10 }, worker));
    this.log.log(`link check: ${rows.length - broken.length}/${rows.length} ok`);
    return { checked: rows.length, broken };
  }
}

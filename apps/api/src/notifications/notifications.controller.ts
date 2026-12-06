import { Controller, ForbiddenException, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/auth.types';
import { AppConfig, CONFIG } from '../config/config';
import { LinkCheckService } from '../resources/link-check.service';
import { NudgeService } from './nudge.service';
import { Throttle } from '../security/rate-limit.decorator';

@Throttle('internal', 10)
@Controller('internal')
export class NotificationsController {
  constructor(private readonly nudges: NudgeService, private readonly links: LinkCheckService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  private guard(secret?: string) {
    const want = Buffer.from(this.cfg.CRON_SECRET);
    const got = Buffer.from(secret ?? '');
    if (!want.length || want.length !== got.length || !timingSafeEqual(want, got)) throw new ForbiddenException();
  }

  /** Trigger for schedulers. Disabled unless CRON_SECRET is set. */
  @Public()
  @Post('nudges/run')
  @HttpCode(200)
  run(@Headers('x-cron-secret') secret?: string) {
    this.guard(secret);
    return this.nudges.run();
  }

  /** Nightly link check: marks dead resource URLs so retrieval skips them (and revives recovered ones). */
  @Public()
  @Post('links/check')
  @HttpCode(200)
  async checkLinks(@Headers('x-cron-secret') secret?: string) {
    this.guard(secret);
    const r = await this.links.run();
    return { checked: r.checked, broken: r.broken.length };
  }
}

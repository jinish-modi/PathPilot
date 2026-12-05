import { Controller, ForbiddenException, Headers, HttpCode, Inject, Post } from '@nestjs/common';
import { timingSafeEqual } from 'node:crypto';
import { Public } from '../auth/auth.types';
import { AppConfig, CONFIG } from '../config/config';
import { NudgeService } from './nudge.service';

@Controller('internal')
export class NotificationsController {
  constructor(private readonly nudges: NudgeService, @Inject(CONFIG) private readonly cfg: AppConfig) {}

  /** Trigger for schedulers. Disabled unless CRON_SECRET is set. */
  @Public()
  @Post('nudges/run')
  @HttpCode(200)
  run(@Headers('x-cron-secret') secret?: string) {
    const want = Buffer.from(this.cfg.CRON_SECRET);
    const got = Buffer.from(secret ?? '');
    if (!want.length || want.length !== got.length || !timingSafeEqual(want, got)) throw new ForbiddenException();
    return this.nudges.run();
  }
}

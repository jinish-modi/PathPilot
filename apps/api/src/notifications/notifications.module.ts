import { Global, Module } from '@nestjs/common';
import { EmailService } from './email.service';
import { NotificationsController } from './notifications.controller';
import { NudgeService } from './nudge.service';

@Global()
@Module({ controllers: [NotificationsController], providers: [EmailService, NudgeService], exports: [EmailService, NudgeService] })
export class NotificationsModule {}

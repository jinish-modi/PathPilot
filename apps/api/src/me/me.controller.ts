import { Body, Controller, Delete, Get, HttpCode, Patch } from '@nestjs/common';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { MeService } from './me.service';
import { Throttle } from '../security/rate-limit.decorator';

const PatchMe = z.object({ name: z.string().max(120).nullable().optional(), timezone: z.string().max(64).optional(), nudgeOptIn: z.boolean().optional() });

@Controller()
export class MeController {
  constructor(private readonly me: MeService) {}

  @Get('me')
  get(@CurrentUser() u: AuthUser) {
    return this.me.get(u.id, u.isAdmin);
  }

  @Patch('me')
  patch(@CurrentUser() u: AuthUser, @Body(new ZodPipe(PatchMe)) body: z.infer<typeof PatchMe>) {
    return this.me.patch(u.id, u.isAdmin, body);
  }

  @Get('me/progress')
  progress(@CurrentUser() u: AuthUser) {
    return this.me.progress(u.id, u.timezone);
  }

  @Delete('me/data')
  @Throttle('destructive', 5, 3600)
  @HttpCode(200)
  deleteData(@CurrentUser() u: AuthUser) {
    return this.me.deleteData(u.id);
  }

  @Delete('me')
  @Throttle('destructive', 5, 3600)
  @HttpCode(200)
  deleteAccount(@CurrentUser() u: AuthUser) {
    return this.me.deleteAccount(u.id);
  }
}

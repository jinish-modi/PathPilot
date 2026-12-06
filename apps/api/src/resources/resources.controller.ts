import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { SuggestResourceBody } from '@pathpilot/shared';
import { z } from 'zod';
import { AdminOnly, AuthUser, CurrentUser, Public } from '../auth/auth.types';
import { ZodPipe } from '../common/zod.pipe';
import { LinkCheckService } from './link-check.service';
import { ResourcesService } from './resources.service';
import { Throttle } from '../security/rate-limit.decorator';

const ListQuery = z.object({
  skill: z.string().max(60).optional(),
  level: z.coerce.number().int().min(1).max(3).optional(),
  limit: z.coerce.number().int().min(1).max(100).optional(),
  offset: z.coerce.number().int().min(0).optional(),
});

@Controller()
export class ResourcesController {
  constructor(private readonly resources: ResourcesService, private readonly links: LinkCheckService) {}

  @Public()
  @Get('resources')
  list(@Query(new ZodPipe(ListQuery)) q: z.infer<typeof ListQuery>) {
    return this.resources.list(q);
  }

  @Post('resources/suggest')
  @Throttle('suggest', 10, 3600)
  suggest(@CurrentUser() u: AuthUser, @Body(new ZodPipe(SuggestResourceBody)) body: z.infer<typeof SuggestResourceBody>) {
    return this.resources.suggest(u.id, body);
  }

  @AdminOnly()
  @Post('admin/link-check')
  linkCheck() {
    return this.links.run();
  }
}

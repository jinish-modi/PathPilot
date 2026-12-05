import { Body, Controller, Get, HttpCode, Param, Post, Sse } from '@nestjs/common';
import { CreateRoadmapBody } from '@pathpilot/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../auth/auth.types';
import { UuidPipe, ZodPipe } from '../common/zod.pipe';
import { RoadmapsService } from './roadmaps.service';

@Controller('roadmaps')
export class RoadmapsController {
  constructor(private readonly roadmaps: RoadmapsService) {}

  @Post()
  @HttpCode(202)
  create(@CurrentUser() u: AuthUser, @Body(new ZodPipe(CreateRoadmapBody)) body: z.infer<typeof CreateRoadmapBody>) {
    return this.roadmaps.create(u.id, body);
  }

  @Get()
  list(@CurrentUser() u: AuthUser) {
    return this.roadmaps.list(u.id);
  }

  @Get(':id')
  get(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string) {
    return this.roadmaps.view(u.id, id);
  }

  @Sse(':id/events')
  async events(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string) {
    return this.roadmaps.stream(u.id, id);
  }

  @Post(':id/replan')
  @HttpCode(202)
  replan(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string) {
    return this.roadmaps.replan(u.id, id);
  }
}

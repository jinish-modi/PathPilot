import { Body, Controller, Param, Patch } from '@nestjs/common';
import { PatchTaskBody } from '@pathpilot/shared';
import { z } from 'zod';
import { AuthUser, CurrentUser } from '../auth/auth.types';
import { UuidPipe, ZodPipe } from '../common/zod.pipe';
import { TasksService } from './tasks.service';

@Controller('tasks')
export class TasksController {
  constructor(private readonly tasks: TasksService) {}

  @Patch(':id')
  patch(@CurrentUser() u: AuthUser, @Param('id', new UuidPipe()) id: string, @Body(new ZodPipe(PatchTaskBody)) body: z.infer<typeof PatchTaskBody>) {
    return this.tasks.setDone(u.id, id, body.done, u.timezone);
  }
}

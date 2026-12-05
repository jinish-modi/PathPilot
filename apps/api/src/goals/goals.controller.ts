import { Controller, Get } from '@nestjs/common';
import { Public } from '../auth/auth.types';
import { GoalsService } from './goals.service';

@Controller()
export class GoalsController {
  constructor(private readonly goals: GoalsService) {}

  @Public()
  @Get('roles')
  roles() {
    return this.goals.listRoles();
  }

  @Public()
  @Get('skills')
  skills() {
    return this.goals.listSkills();
  }
}

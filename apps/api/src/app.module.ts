import { Module } from '@nestjs/common';
import { AdminModule } from './admin/admin.module';
import { AuthModule } from './auth/auth.module';
import { ConfigModule } from './config/config.module';
import { GapsModule } from './gaps/gaps.module';
import { GoalsModule } from './goals/goals.module';
import { HealthModule } from './health/health.module';
import { LlmModule } from './llm/llm.module';
import { MeModule } from './me/me.module';
import { NotificationsModule } from './notifications/notifications.module';
import { PrismaModule } from './prisma/prisma.module';
import { ProfilesModule } from './profiles/profiles.module';
import { RedisModule } from './redis/redis.module';
import { ResourcesModule } from './resources/resources.module';
import { RoadmapsModule } from './roadmaps/roadmaps.module';
import { SecurityModule } from './security/security.module';
import { SeedModule } from './seed/seed.module';
import { TasksModule } from './tasks/tasks.module';

@Module({
  imports: [
    ConfigModule, PrismaModule, RedisModule, AuthModule, SecurityModule, LlmModule, GoalsModule, GapsModule, ResourcesModule,
    ProfilesModule, RoadmapsModule, TasksModule, MeModule, NotificationsModule, AdminModule, HealthModule, SeedModule,
  ],
})
export class AppModule {}

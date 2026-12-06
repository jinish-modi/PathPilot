import { Controller, Get, Inject, ServiceUnavailableException } from '@nestjs/common';
import Redis from 'ioredis';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { Public } from '../auth/auth.types';
import { SkipThrottle } from '../security/rate-limit.decorator';

@SkipThrottle()
@Controller('health')
export class HealthController {
  constructor(private readonly prisma: PrismaService, @Inject(REDIS) private readonly redis: Redis) {}

  @Public()
  @Get()
  async health() {
    const [db, redis] = await Promise.all([
      this.prisma.$queryRaw`SELECT 1`.then(() => true, () => false),
      this.redis.ping().then((r) => r === 'PONG', () => false),
    ]);
    const body = { status: db && redis ? 'ok' : 'degraded', db, redis, time: new Date().toISOString() };
    if (!db || !redis) throw new ServiceUnavailableException(body);
    return body;
  }
}

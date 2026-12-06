import { Global, Module } from '@nestjs/common';
import { APP_GUARD } from '@nestjs/core';
import { AuthGuard } from '../auth/auth.guard';
import { IpRateLimitGuard, UserRateLimitGuard } from './rate-limit.guard';
import { RateLimiter } from './rate-limiter.service';

/** Guard order matters: IP limit -> authentication -> per-user limit. */
@Global()
@Module({
  providers: [
    RateLimiter,
    { provide: APP_GUARD, useClass: IpRateLimitGuard },
    { provide: APP_GUARD, useClass: AuthGuard },
    { provide: APP_GUARD, useClass: UserRateLimitGuard },
  ],
  exports: [RateLimiter],
})
export class SecurityModule {}

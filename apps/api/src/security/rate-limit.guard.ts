import { CanActivate, ExecutionContext, HttpException, HttpStatus, Inject, Injectable } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { AppConfig, CONFIG } from '../config/config';
import { HitResult, RateLimiter } from './rate-limiter.service';
import { SKIP_THROTTLE, THROTTLE, ThrottleOptions } from './rate-limit.decorator';

export function reject(res: Response, r: HitResult, message = 'Too many requests. Please slow down and try again shortly.'): never {
  res.setHeader('Retry-After', String(r.resetSec));
  throw new HttpException({ statusCode: 429, error: 'Too Many Requests', message }, HttpStatus.TOO_MANY_REQUESTS);
}

function setHeaders(res: Response, r: HitResult) {
  res.setHeader('RateLimit-Limit', String(r.limit));
  res.setHeader('RateLimit-Remaining', String(r.remaining));
  res.setHeader('RateLimit-Reset', String(r.resetSec));
}

abstract class BaseGuard implements CanActivate {
  constructor(protected readonly reflector: Reflector, protected readonly limiter: RateLimiter, protected readonly cfg: AppConfig) {}
  protected abstract scope(req: Request & { user?: { id: string } }): string | null;
  protected abstract globalLimit(): number;

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    if (!this.cfg.RATE_LIMIT_ENABLED) return true;
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(SKIP_THROTTLE, targets)) return true;
    const http = ctx.switchToHttp();
    const req = http.getRequest<Request & { user?: { id: string } }>();
    const res = http.getResponse<Response>();
    const who = this.scope(req);
    if (!who) return true;
    const route = this.reflector.getAllAndOverride<ThrottleOptions | undefined>(THROTTLE, targets);

    const global = await this.limiter.hit(`g:${who}`, this.globalLimit(), 60);
    setHeaders(res, global);
    if (!global.allowed) reject(res, global);
    if (route) {
      const r = await this.limiter.hit(`r:${route.name}:${who}`, route.limit, route.windowSec);
      setHeaders(res, r);
      if (!r.allowed) reject(res, r);
    }
    return true;
  }
}

/** Runs before authentication, so floods are cut off before any database or JWKS work. */
@Injectable()
export class IpRateLimitGuard extends BaseGuard {
  constructor(reflector: Reflector, limiter: RateLimiter, @Inject(CONFIG) cfg: AppConfig) { super(reflector, limiter, cfg); }
  protected scope(req: Request) { return `ip:${req.ip ?? req.socket?.remoteAddress ?? 'unknown'}`; }
  protected globalLimit() { return this.cfg.RATE_LIMIT_IP_PER_MIN; }
}

/** Runs after authentication: one noisy account cannot hog capacity even when spread over many IPs. */
@Injectable()
export class UserRateLimitGuard extends BaseGuard {
  constructor(reflector: Reflector, limiter: RateLimiter, @Inject(CONFIG) cfg: AppConfig) { super(reflector, limiter, cfg); }
  protected scope(req: Request & { user?: { id: string } }) { return req.user ? `user:${req.user.id}` : null; }
  protected globalLimit() { return this.cfg.RATE_LIMIT_USER_PER_MIN; }
}

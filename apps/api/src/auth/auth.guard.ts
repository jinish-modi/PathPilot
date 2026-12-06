import { CanActivate, ExecutionContext, ForbiddenException, Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { Reflector } from '@nestjs/core';
import { Request, Response } from 'express';
import { AppConfig, CONFIG } from '../config/config';
import { reject } from '../security/rate-limit.guard';
import { RateLimiter } from '../security/rate-limiter.service';
import { AuthService } from './auth.service';
import { ADMIN_ONLY, IS_PUBLIC } from './auth.types';

const FAIL_WINDOW_SEC = 15 * 60;

@Injectable()
export class AuthGuard implements CanActivate {
  constructor(
    private readonly reflector: Reflector,
    private readonly auth: AuthService,
    private readonly limiter: RateLimiter,
    @Inject(CONFIG) private readonly cfg: AppConfig,
  ) {}

  async canActivate(ctx: ExecutionContext): Promise<boolean> {
    const targets = [ctx.getHandler(), ctx.getClass()];
    if (this.reflector.getAllAndOverride<boolean>(IS_PUBLIC, targets)) return true;
    const http = ctx.switchToHttp();
    const req = http.getRequest<Request & { user?: unknown }>();
    const res = http.getResponse<Response>();
    const key = `authfail:${req.ip ?? 'unknown'}`;

    // A client that keeps presenting bad credentials is locked out for the rest of the window (blocks token guessing).
    if (this.cfg.RATE_LIMIT_ENABLED) {
      const state = await this.limiter.peek(key, this.cfg.AUTH_FAIL_MAX, FAIL_WINDOW_SEC);
      if (!state.allowed) reject(res, state, 'Too many failed sign-in attempts. Try again later.');
    }
    try {
      req.user = await this.auth.authenticate(req.headers);
    } catch (e) {
      if (e instanceof UnauthorizedException && this.cfg.RATE_LIMIT_ENABLED) await this.limiter.hit(key, this.cfg.AUTH_FAIL_MAX, FAIL_WINDOW_SEC);
      throw e;
    }
    if (this.reflector.getAllAndOverride<boolean>(ADMIN_ONLY, targets) && !(req.user as { isAdmin: boolean }).isAdmin) throw new ForbiddenException('Admins only');
    return true;
  }
}

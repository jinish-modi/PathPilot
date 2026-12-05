import { Inject, Injectable, UnauthorizedException } from '@nestjs/common';
import { createRemoteJWKSet, jwtVerify, JWTVerifyGetKey } from 'jose';
import { AppConfig, CONFIG } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { AuthUser } from './auth.types';

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

@Injectable()
export class AuthService {
  private jwks?: JWTVerifyGetKey;
  private readonly admins: Set<string>;

  constructor(
    @Inject(CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {
    this.admins = new Set(cfg.ADMIN_EMAILS.split(',').map((s) => s.trim().toLowerCase()).filter(Boolean));
  }

  /** Resolve the signed-in user from request headers, creating the row on first sight. */
  async authenticate(headers: Record<string, string | string[] | undefined>): Promise<AuthUser> {
    const identity = this.cfg.AUTH_MODE === 'dev' ? this.devIdentity(headers) : await this.clerkIdentity(headers);
    const user = await this.upsertUser(identity);
    return {
      id: user.id,
      authId: user.authId,
      email: user.email,
      name: user.name,
      timezone: user.timezone,
      isAdmin: this.admins.has(user.email.toLowerCase()),
    };
  }

  private devIdentity(headers: Record<string, string | string[] | undefined>) {
    const raw = headers['x-dev-user'];
    const email = (Array.isArray(raw) ? raw[0] : raw)?.trim().toLowerCase();
    if (!email || !EMAIL_RE.test(email) || email.length > 200) throw new UnauthorizedException('Missing or invalid x-dev-user header');
    return { authId: `dev:${email}`, email, name: email.split('@')[0] };
  }

  private async clerkIdentity(headers: Record<string, string | string[] | undefined>) {
    const raw = headers['authorization'];
    const h = Array.isArray(raw) ? raw[0] : raw;
    const m = h?.match(/^Bearer\s+(.+)$/i);
    if (!m) throw new UnauthorizedException('Missing bearer token');
    this.jwks ??= createRemoteJWKSet(new URL(this.cfg.CLERK_JWKS_URL));
    try {
      const { payload } = await jwtVerify(m[1], this.jwks, { issuer: this.cfg.CLERK_ISSUER });
      if (!payload.sub) throw new Error('no sub');
      const email = String(payload['email'] ?? payload['email_address'] ?? '').toLowerCase();
      return {
        authId: payload.sub,
        email: EMAIL_RE.test(email) ? email : `${payload.sub}@users.invalid`,
        name: (payload['name'] as string | undefined) ?? null,
      };
    } catch {
      throw new UnauthorizedException('Invalid or expired token');
    }
  }

  private async upsertUser(id: { authId: string; email: string; name: string | null }) {
    const existing = await this.prisma.user.findUnique({ where: { authId: id.authId } });
    if (existing) {
      if (existing.email !== id.email && !id.email.endsWith('@users.invalid')) {
        return this.prisma.user.update({ where: { id: existing.id }, data: { email: id.email } });
      }
      return existing;
    }
    try {
      return await this.prisma.user.create({ data: { authId: id.authId, email: id.email, name: id.name } });
    } catch (e: any) {
      if (e?.code === 'P2002') return this.prisma.user.findUniqueOrThrow({ where: { authId: id.authId } }); // concurrent first request
      throw e;
    }
  }
}

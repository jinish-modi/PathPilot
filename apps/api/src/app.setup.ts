import { INestApplication } from '@nestjs/common';
import { json, urlencoded } from 'express';
import { requestId } from './security/request-id.middleware';
import helmet from 'helmet';
import { LlmErrorFilter } from './common/llm-errors.filter';
import { AppConfig, CONFIG } from './config/config';

/** Shared by main.ts and the e2e tests so both run the same HTTP stack. */
export function configureApp(app: INestApplication) {
  const cfg = app.get<AppConfig>(CONFIG);
  app.setGlobalPrefix('api/v1');
  // Only trust X-Forwarded-For when explicitly told how many proxies sit in front; otherwise clients could spoof their IP past the rate limiter.
  const tp = cfg.TRUST_PROXY;
  (app as unknown as { set: (k: string, v: unknown) => void }).set('trust proxy', /^\d+$/.test(tp) ? Number(tp) : tp === 'false' ? false : tp);
  app.use(requestId);
  // This is a JSON API: it never serves HTML, so lock the browser policy down completely.
  app.use(helmet({ contentSecurityPolicy: { directives: { defaultSrc: ["'none'"], frameAncestors: ["'none'"] } }, crossOriginResourcePolicy: { policy: 'same-site' }, referrerPolicy: { policy: 'no-referrer' } }));
  app.use(json({ limit: '200kb' }));
  app.use(urlencoded({ extended: true, limit: '200kb' }));
  app.enableCors({ origin: cfg.CORS_ORIGIN.split(',').map((s) => s.trim()), credentials: false, allowedHeaders: ['content-type', 'authorization', 'x-dev-user'], exposedHeaders: ['RateLimit-Limit', 'RateLimit-Remaining', 'RateLimit-Reset', 'Retry-After', 'X-Request-Id'], maxAge: 600 });
  app.useGlobalFilters(new LlmErrorFilter());
  app.enableShutdownHooks();
  return app;
}

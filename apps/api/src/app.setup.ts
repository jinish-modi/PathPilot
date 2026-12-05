import { INestApplication } from '@nestjs/common';
import { json, urlencoded } from 'express';
import helmet from 'helmet';
import { LlmErrorFilter } from './common/llm-errors.filter';
import { AppConfig, CONFIG } from './config/config';

/** Shared by main.ts and the e2e tests so both run the same HTTP stack. */
export function configureApp(app: INestApplication) {
  const cfg = app.get<AppConfig>(CONFIG);
  app.setGlobalPrefix('api/v1');
  app.use(helmet());
  app.use(json({ limit: '200kb' }));
  app.use(urlencoded({ extended: true, limit: '200kb' }));
  app.enableCors({ origin: cfg.CORS_ORIGIN.split(',').map((s) => s.trim()), credentials: false, allowedHeaders: ['content-type', 'authorization', 'x-dev-user'] });
  app.useGlobalFilters(new LlmErrorFilter());
  app.enableShutdownHooks();
  return app;
}

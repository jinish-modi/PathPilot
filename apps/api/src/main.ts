import 'dotenv/config';
import 'reflect-metadata';
import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { NestExpressApplication } from '@nestjs/platform-express';
import { AppModule } from './app.module';
import { configureApp } from './app.setup';
import { AppConfig, CONFIG } from './config/config';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);
  configureApp(app);
  const cfg = app.get<AppConfig>(CONFIG);
  const server = await app.listen(cfg.PORT, '0.0.0.0');
  // Slow-loris protection: bound how long a client may take to send headers/body.
  server.headersTimeout = 20_000;
  server.requestTimeout = 60_000;
  server.keepAliveTimeout = 5_000;
  new Logger('Bootstrap').log(`PathPilot API on :${cfg.PORT} (auth=${cfg.AUTH_MODE}, llm=${cfg.LLM_MODE}, embeddings=${cfg.EMBEDDINGS_PROVIDER})`);
}
bootstrap().catch((e) => {
  console.error(e);
  process.exit(1);
});

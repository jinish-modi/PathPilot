import 'reflect-metadata';
import { INestApplication } from '@nestjs/common';
import { Test } from '@nestjs/testing';
import Redis from 'ioredis';
import request from 'supertest';
import { AppModule } from '../src/app.module';
import { configureApp } from '../src/app.setup';
import { LLM_CLIENT, LlmClient } from '../src/llm/types';
import { PrismaService } from '../src/prisma/prisma.service';
import { SeedService } from '../src/seed/seed.service';

export const TEST_DB = process.env.TEST_DATABASE_URL ?? 'postgresql://pathpilot:pathpilot@localhost:5432/pathpilot_test';
export const TEST_REDIS = process.env.TEST_REDIS_URL ?? 'redis://localhost:6379/1';

export interface TestApp {
  app: INestApplication;
  prisma: PrismaService;
  redis: Redis;
  http: ReturnType<typeof request>;
  as: (email: string) => { get: (u: string) => request.Test; post: (u: string) => request.Test; patch: (u: string) => request.Test; del: (u: string) => request.Test };
  close: () => Promise<void>;
}

export async function makeApp(env: Record<string, string> = {}, llm?: LlmClient): Promise<TestApp> {
  Object.assign(process.env, {
    NODE_ENV: 'test', DATABASE_URL: TEST_DB, REDIS_URL: TEST_REDIS, ENCRYPTION_KEY: 'ab'.repeat(32), AUTH_MODE: 'dev', LLM_MODE: 'mock',
    EMBEDDINGS_PROVIDER: 'local', EMAIL_PROVIDER: 'console', ADMIN_EMAILS: 'admin@test.dev', CRON_SECRET: 'cron-secret', ROADMAPS_PER_DAY: '5', RUN_WORKER: 'true', RATE_LIMIT_ENABLED: 'false',
    DATA_DIR: new URL('../../../data', `file://${__dirname}/`).pathname, ...env,
  });
  let b = Test.createTestingModule({ imports: [AppModule] });
  if (llm) b = b.overrideProvider(LLM_CLIENT).useValue(llm);
  const mod = await b.compile();
  const app = mod.createNestApplication();
  configureApp(app);
  await app.init();
  await app.listen(0); // a real listener so SSE tests can open sockets; supertest reuses it
  const prisma = app.get(PrismaService);
  const redis = new Redis(TEST_REDIS);
  await redis.flushdb();
  await prisma.$executeRawUnsafe('TRUNCATE users, profiles, roadmaps, phases, tasks, gap_items, progress_events, llm_calls, resource_suggestions CASCADE');
  await app.get(SeedService).seedAll();
  await prisma.resource.updateMany({ data: { linkOk: true } });
  const http = request(app.getHttpServer());
  const as = (email: string) => ({
    get: (u: string) => request(app.getHttpServer()).get(`/api/v1${u}`).set('x-dev-user', email),
    post: (u: string) => request(app.getHttpServer()).post(`/api/v1${u}`).set('x-dev-user', email),
    patch: (u: string) => request(app.getHttpServer()).patch(`/api/v1${u}`).set('x-dev-user', email),
    del: (u: string) => request(app.getHttpServer()).delete(`/api/v1${u}`).set('x-dev-user', email),
  });
  return { app, prisma, redis, http, as, close: async () => { await app.close(); redis.disconnect(); } };
}

export const CV_BACKEND = `Priya Sharma
priya.sharma@example.com | +91 98765 43210 | 12 Park Street, Ahmedabad

Senior Backend Developer | Acme Cloud | 2018 - Present
- Built REST APIs with NestJS and TypeScript serving 2M requests a day
- Designed PostgreSQL schemas with Prisma and optimised slow queries, cutting p99 latency by 40%
- Led a team of 4 engineers and ran code review for the whole squad
- Deployed services on AWS using Docker and GitHub Actions CI/CD pipelines
- Added Redis caching and BullMQ queues for background jobs

Backend Developer | Startup Labs | 2015 - 2018
- Developed Node.js microservices and wrote Jest unit tests
- Wrote Bash scripts on Linux servers`;

export const CV_FRESHER = `Rahul Verma
Fresher | B.Tech Computer Science 2025
- Final year project: built a Python Flask app with SQL queries and a small REST API
- Learned Git and GitHub through college projects and a hackathon prototype
- Internship: wrote Python scripts to clean data for a small analytics team (3 months)`;

export async function waitFor<T>(fn: () => Promise<T | undefined | false>, ms = 30_000, step = 100): Promise<T> {
  const t0 = Date.now();
  for (;;) {
    const v = await fn();
    if (v) return v;
    if (Date.now() - t0 > ms) throw new Error('waitFor timed out');
    await new Promise((r) => setTimeout(r, step));
  }
}

export async function uploadProfile(t: TestApp, email: string, text = CV_BACKEND) {
  const res = await t.as(email).post('/profiles').send({ text });
  if (res.status !== 201) throw new Error(`profile upload failed: ${res.status} ${JSON.stringify(res.body)}`);
  return res.body as { id: string; skills: { slug: string; level: number; evidence: string }[]; reused: boolean };
}

export async function generate(t: TestApp, email: string, body: object) {
  const res = await t.as(email).post('/roadmaps').send(body);
  if (res.status !== 202) throw new Error(`create roadmap failed: ${res.status} ${JSON.stringify(res.body)}`);
  const id = res.body.id as string;
  return waitFor(async () => {
    const v = await t.as(email).get(`/roadmaps/${id}`);
    return v.body.status !== 'queued' ? v.body : undefined;
  });
}

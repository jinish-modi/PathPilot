import { z } from 'zod';

const bool = z.enum(['true', 'false']).transform((v) => v === 'true');

const Env = z.object({
  NODE_ENV: z.enum(['development', 'test', 'production']).default('development'),
  PORT: z.coerce.number().int().default(4000),
  DATABASE_URL: z.string().min(1),
  REDIS_URL: z.string().default('redis://localhost:6379'),
  CORS_ORIGIN: z.string().default('http://localhost:3000'),
  APP_URL: z.string().default('http://localhost:3000'),
  ENCRYPTION_KEY: z.string().min(32),

  AUTH_MODE: z.enum(['dev', 'clerk']).default('dev'),
  CLERK_JWKS_URL: z.string().optional().default(''),
  CLERK_ISSUER: z.string().optional().default(''),
  ADMIN_EMAILS: z.string().optional().default(''),

  LLM_MODE: z.enum(['mock', 'anthropic']).default('mock'),
  ANTHROPIC_API_KEY: z.string().optional().default(''),
  LLM_PARSE_MODEL: z.string().default('claude-haiku-5-5'),
  LLM_PLAN_MODEL: z.string().default('claude-sonnet-5-5'),
  /** USD per million tokens as JSON: {"model-id":{"in":1,"out":5}} — estimates, override to match your price sheet. */
  LLM_PRICING: z.string().optional().default(''),

  EMBEDDINGS_PROVIDER: z.enum(['local', 'voyage', 'openai']).default('local'),
  VOYAGE_API_KEY: z.string().optional().default(''),
  OPENAI_API_KEY: z.string().optional().default(''),

  EMAIL_PROVIDER: z.enum(['console', 'resend']).default('console'),
  EMAIL_FROM: z.string().default('PathPilot <nudges@example.com>'),
  RESEND_API_KEY: z.string().optional().default(''),

  ROADMAPS_PER_DAY: z.coerce.number().int().min(1).default(5),
  UPLOAD_MAX_BYTES: z.coerce.number().int().default(5 * 1024 * 1024),
  PLAN_CACHE_TTL_SECONDS: z.coerce.number().int().default(7 * 24 * 3600),
  RUN_WORKER: bool.default('true'),
  /** Hops of reverse proxy to trust for X-Forwarded-For: 0/false = none (use the socket address), N = hop count, or a preset like loopback. */
  TRUST_PROXY: z.string().default('0'),
  RATE_LIMIT_ENABLED: bool.default('true'),
  RATE_LIMIT_IP_PER_MIN: z.coerce.number().int().min(1).default(120),
  RATE_LIMIT_USER_PER_MIN: z.coerce.number().int().min(1).default(90),
  AUTH_FAIL_MAX: z.coerce.number().int().min(1).default(20),
  CRON_SECRET: z.string().optional().default(''),
});

export type AppConfig = z.infer<typeof Env>;
export const CONFIG = Symbol('CONFIG');

export function loadConfig(env: NodeJS.ProcessEnv = process.env): AppConfig {
  const parsed = Env.safeParse(env);
  if (!parsed.success) {
    const msg = parsed.error.issues.map((i) => `${i.path.join('.')}: ${i.message}`).join('; ');
    throw new Error(`Invalid environment: ${msg}`);
  }
  const c = parsed.data;
  if (c.NODE_ENV === 'production' && c.AUTH_MODE === 'dev') throw new Error('AUTH_MODE=dev is not allowed when NODE_ENV=production');
  if (c.AUTH_MODE === 'clerk' && (!c.CLERK_JWKS_URL || !c.CLERK_ISSUER)) throw new Error('AUTH_MODE=clerk needs CLERK_JWKS_URL and CLERK_ISSUER');
  if (c.LLM_MODE === 'anthropic' && !c.ANTHROPIC_API_KEY) throw new Error('LLM_MODE=anthropic needs ANTHROPIC_API_KEY');
  if (c.EMBEDDINGS_PROVIDER === 'voyage' && !c.VOYAGE_API_KEY) throw new Error('EMBEDDINGS_PROVIDER=voyage needs VOYAGE_API_KEY');
  if (c.EMBEDDINGS_PROVIDER === 'openai' && !c.OPENAI_API_KEY) throw new Error('EMBEDDINGS_PROVIDER=openai needs OPENAI_API_KEY');
  if (c.EMAIL_PROVIDER === 'resend' && !c.RESEND_API_KEY) throw new Error('EMAIL_PROVIDER=resend needs RESEND_API_KEY');
  if (c.NODE_ENV === 'production' && c.CORS_ORIGIN.split(',').some((o) => o.trim() === '*' || !/^https?:\/\//.test(o.trim()))) throw new Error('CORS_ORIGIN must list explicit http(s) origins in production, never *');
  if (c.NODE_ENV === 'production' && !c.RATE_LIMIT_ENABLED) throw new Error('RATE_LIMIT_ENABLED cannot be false in production');
  if (c.NODE_ENV === 'production' && /^0+$/.test(c.ENCRYPTION_KEY)) throw new Error('ENCRYPTION_KEY must be a real secret in production');
  return c;
}

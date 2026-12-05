import { loadConfig } from './config';

const base = { DATABASE_URL: 'postgres://x', ENCRYPTION_KEY: 'f'.repeat(64) };
describe('loadConfig', () => {
  it('applies defaults', () => {
    const c = loadConfig({ ...base });
    expect(c.AUTH_MODE).toBe('dev');
    expect(c.LLM_MODE).toBe('mock');
    expect(c.ROADMAPS_PER_DAY).toBe(5);
    expect(c.RUN_WORKER).toBe(true);
  });
  it('refuses dev auth in production', () => {
    expect(() => loadConfig({ ...base, NODE_ENV: 'production' })).toThrow(/AUTH_MODE=dev/);
  });
  it('refuses the placeholder encryption key in production', () => {
    expect(() => loadConfig({ DATABASE_URL: 'x', ENCRYPTION_KEY: '0'.repeat(64), NODE_ENV: 'production', AUTH_MODE: 'clerk', CLERK_JWKS_URL: 'https://a', CLERK_ISSUER: 'https://a' })).toThrow(/ENCRYPTION_KEY/);
  });
  it('requires keys for real providers', () => {
    expect(() => loadConfig({ ...base, LLM_MODE: 'anthropic' })).toThrow(/ANTHROPIC_API_KEY/);
    expect(() => loadConfig({ ...base, AUTH_MODE: 'clerk' })).toThrow(/CLERK/);
    expect(() => loadConfig({ ...base, EMBEDDINGS_PROVIDER: 'voyage' })).toThrow(/VOYAGE/);
    expect(() => loadConfig({ ...base, EMAIL_PROVIDER: 'resend' })).toThrow(/RESEND/);
  });
  it('rejects a short key and missing database url', () => {
    expect(() => loadConfig({ DATABASE_URL: 'x', ENCRYPTION_KEY: 'short' })).toThrow(/Invalid environment/);
    expect(() => loadConfig({ ENCRYPTION_KEY: 'f'.repeat(64) })).toThrow(/DATABASE_URL/);
  });
});

import { RateLimiter } from './rate-limiter.service';

class FakeRedis {
  store = new Map<string, number>();
  multi() {
    const ops: (() => unknown)[] = [];
    const m = { incr: (k: string) => { ops.push(() => { this.store.set(k, (this.store.get(k) ?? 0) + 1); return this.store.get(k); }); return m; }, expire: () => m, exec: async () => ops.map((o) => [null, o()]) };
    return m;
  }
  async get(k: string) { return this.store.get(k)?.toString() ?? null; }
}

describe('RateLimiter', () => {
  const t0 = Date.UTC(2026, 0, 1, 0, 0, 10);
  it('allows up to the limit then blocks, counting down remaining', async () => {
    const rl = new RateLimiter(new FakeRedis() as never);
    const r = [];
    for (let i = 0; i < 4; i++) r.push(await rl.hit('k', 3, 60, t0));
    expect(r.map((x) => x.allowed)).toEqual([true, true, true, false]);
    expect(r.map((x) => x.remaining)).toEqual([2, 1, 0, 0]);
    expect(r[3].resetSec).toBe(50);
  });
  it('resets in the next window and isolates keys', async () => {
    const rl = new RateLimiter(new FakeRedis() as never);
    await rl.hit('a', 1, 60, t0); await rl.hit('a', 1, 60, t0);
    expect((await rl.hit('a', 1, 60, t0 + 60_000)).allowed).toBe(true);
    expect((await rl.hit('b', 1, 60, t0)).allowed).toBe(true);
  });
  it('peek does not consume', async () => {
    const rl = new RateLimiter(new FakeRedis() as never);
    await rl.hit('p', 2, 60, t0);
    expect((await rl.peek('p', 2, 60, t0)).remaining).toBe(1);
    expect((await rl.peek('p', 2, 60, t0)).remaining).toBe(1);
    await rl.hit('p', 2, 60, t0);
    expect((await rl.peek('p', 2, 60, t0)).allowed).toBe(false);
  });
  it('fails open when Redis errors', async () => {
    const rl = new RateLimiter({ multi: () => { throw new Error('down'); }, get: async () => { throw new Error('down'); } } as never);
    expect((await rl.hit('x', 1, 60)).allowed).toBe(true);
    expect((await rl.peek('x', 1, 60)).allowed).toBe(true);
  });
});

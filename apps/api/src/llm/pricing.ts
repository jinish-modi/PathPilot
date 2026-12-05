import { Usage } from './types';

export interface Price {
  in: number; // USD per million input tokens
  out: number; // USD per million output tokens
}

/** Estimates. Override with LLM_PRICING='{"model":{"in":3,"out":15}}' to match your price sheet. */
const DEFAULTS: { match: RegExp; price: Price }[] = [
  { match: /haiku/i, price: { in: 1, out: 5 } },
  { match: /sonnet/i, price: { in: 3, out: 15 } },
  { match: /opus/i, price: { in: 15, out: 75 } },
];
const FALLBACK: Price = { in: 3, out: 15 };

export function priceFor(model: string, overrides?: string): Price {
  if (overrides) {
    try {
      const o = JSON.parse(overrides) as Record<string, Price>;
      if (o[model]) return o[model];
    } catch {
      /* ignore malformed override, fall back to defaults */
    }
  }
  return DEFAULTS.find((d) => d.match.test(model))?.price ?? FALLBACK;
}

/** Cache reads cost 10% of input, cache writes 125%. */
export function costUsd(model: string, u: Usage, overrides?: string): number {
  const p = priceFor(model, overrides);
  const cost = (u.inputTokens * p.in + u.outputTokens * p.out + u.cacheReadTokens * p.in * 0.1 + u.cacheWriteTokens * p.in * 1.25) / 1_000_000;
  return Math.round(cost * 1e6) / 1e6;
}

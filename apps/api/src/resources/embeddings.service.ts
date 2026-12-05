import { Inject, Injectable } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config/config';

export const EMBED_DIMS = 1024;
export type EmbedKind = 'document' | 'query';

const STOP = new Set(['the', 'and', 'for', 'with', 'from', 'that', 'this', 'are', 'you', 'your', 'how', 'what', 'into', 'about', 'level']);

function fnv1a(s: string, seed = 0x811c9dc5): number {
  let h = seed >>> 0;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193) >>> 0;
  }
  return h >>> 0;
}

/** Offline embedding: hashed unigrams + bigrams into 1024 dims, L2-normalised. Lexical, but deterministic and free. */
export function localEmbedding(text: string): number[] {
  const toks = text.toLowerCase().split(/[^a-z0-9+#]+/).filter((t) => t.length >= 2 && !STOP.has(t));
  const v = new Array<number>(EMBED_DIMS).fill(0);
  const add = (tok: string, w: number) => {
    const idx = fnv1a(tok) % EMBED_DIMS;
    v[idx] += (fnv1a(tok, 0x9747b28c) & 1 ? 1 : -1) * w;
  };
  toks.forEach((t, i) => {
    add(t, 1);
    if (i > 0) add(`${toks[i - 1]}_${t}`, 0.5);
  });
  const norm = Math.sqrt(v.reduce((s, x) => s + x * x, 0));
  if (norm === 0) {
    v[0] = 1;
    return v;
  }
  return v.map((x) => x / norm);
}

@Injectable()
export class EmbeddingsService {
  constructor(@Inject(CONFIG) private readonly cfg: AppConfig) {}

  get provider() {
    return this.cfg.EMBEDDINGS_PROVIDER;
  }

  async embed(texts: string[], kind: EmbedKind): Promise<number[][]> {
    if (!texts.length) return [];
    switch (this.cfg.EMBEDDINGS_PROVIDER) {
      case 'local':
        return texts.map(localEmbedding);
      case 'voyage':
        return this.batched(texts, 64, (b) => this.voyage(b, kind));
      case 'openai':
        return this.batched(texts, 64, (b) => this.openai(b));
    }
  }

  async embedOne(text: string, kind: EmbedKind): Promise<number[]> {
    return (await this.embed([text], kind))[0];
  }

  private async batched(texts: string[], size: number, fn: (b: string[]) => Promise<number[][]>) {
    const out: number[][] = [];
    for (let i = 0; i < texts.length; i += size) out.push(...(await fn(texts.slice(i, i + size))));
    return out;
  }

  private async voyage(input: string[], kind: EmbedKind): Promise<number[][]> {
    const res = await fetch('https://api.voyageai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.VOYAGE_API_KEY}` },
      body: JSON.stringify({ input, model: 'voyage-3', input_type: kind, output_dimension: EMBED_DIMS }),
    });
    return this.parse(res, 'Voyage');
  }

  private async openai(input: string[]): Promise<number[][]> {
    const res = await fetch('https://api.openai.com/v1/embeddings', {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${this.cfg.OPENAI_API_KEY}` },
      body: JSON.stringify({ input, model: 'text-embedding-3-small', dimensions: EMBED_DIMS }),
    });
    return this.parse(res, 'OpenAI');
  }

  private async parse(res: Response, who: string): Promise<number[][]> {
    if (!res.ok) throw new Error(`${who} embeddings failed: HTTP ${res.status}`);
    const body = (await res.json()) as { data?: { embedding: number[]; index?: number }[] };
    const rows = [...(body.data ?? [])].sort((a, b) => (a.index ?? 0) - (b.index ?? 0));
    if (!rows.length || rows.some((r) => r.embedding.length !== EMBED_DIMS)) throw new Error(`${who} returned embeddings of the wrong size (expected ${EMBED_DIMS})`);
    return rows.map((r) => r.embedding);
  }
}

export const toVectorLiteral = (v: number[]) => `[${v.map((x) => Number(x.toFixed(6))).join(',')}]`;

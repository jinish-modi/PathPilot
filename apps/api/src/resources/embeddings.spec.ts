import { EMBED_DIMS, localEmbedding } from './embeddings.service';

const cos = (a: number[], b: number[]) => a.reduce((s, x, i) => s + x * b[i], 0);
describe('localEmbedding', () => {
  it('is deterministic, 1024-d and unit length', () => {
    const v = localEmbedding('Learn Kubernetes basics');
    expect(v).toHaveLength(EMBED_DIMS);
    expect(v).toEqual(localEmbedding('Learn Kubernetes basics'));
    expect(Math.sqrt(v.reduce((s, x) => s + x * x, 0))).toBeCloseTo(1, 6);
  });
  it('ranks related text above unrelated text', () => {
    const q = localEmbedding('kubernetes cluster tutorial');
    expect(cos(q, localEmbedding('Kubernetes concepts: pods, services and clusters'))).toBeGreaterThan(cos(q, localEmbedding('Tailwind CSS design tokens for marketing sites')));
  });
  it('handles empty and symbol-only input without NaN', () => {
    for (const t of ['', '   ', '!!!']) expect(localEmbedding(t).every(Number.isFinite)).toBe(true);
  });
});

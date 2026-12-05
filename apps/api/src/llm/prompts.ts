import { readFileSync } from 'node:fs';
import { join } from 'node:path';

export interface Prompt {
  name: string;
  version: number;
  body: string;
  id: string; // name@version
}

const cache = new Map<string, Prompt>();

/** Prompts live in prompts/*.md with a `version:` front-matter line; the id is stored on each roadmap so eval results map to prompt changes. */
export function loadPrompt(name: 'parse-cv' | 'plan-roadmap' | 'custom-goal'): Prompt {
  const hit = cache.get(name);
  if (hit) return hit;
  const raw = readFileSync(join(__dirname, 'prompts', `${name}.md`), 'utf8');
  const m = raw.match(/^---\r?\nversion:\s*(\d+)\r?\n---\r?\n([\s\S]*)$/);
  if (!m) throw new Error(`Prompt ${name} is missing version front matter`);
  const p = { name, version: Number(m[1]), body: m[2].trim(), id: `${name}@${m[1]}` };
  cache.set(name, p);
  return p;
}

export function fill(body: string, vars: Record<string, string | number>): string {
  return body.replace(/\{(\w+)\}/g, (whole, k) => (k in vars ? String(vars[k]) : whole));
}

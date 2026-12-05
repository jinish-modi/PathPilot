#!/usr/bin/env node
// Verifies every URL in data/resources/*.yaml. Exit 1 if any link is dead.
// Run on a machine with open internet (CI runs it before deploy): `pnpm links:check`
import { readFileSync, readdirSync } from 'node:fs';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const { parse } = require('yaml');
const { checkUrl } = require('../packages/shared/dist');

const dir = new URL('../data/resources/', import.meta.url);
const items = readdirSync(dir).filter((f) => f.endsWith('.yaml')).flatMap((f) => parse(readFileSync(new URL(f, dir), 'utf8')).resources.map((r) => ({ ...r, file: f })));
const bad = [];
let i = 0;
async function worker() {
  while (i < items.length) {
    const r = items[i++];
    const res = await checkUrl(r.url);
    if (!res.ok) bad.push({ file: r.file, url: r.url, status: res.status, error: res.error });
  }
}
await Promise.all(Array.from({ length: 12 }, worker));
console.log(`${items.length - bad.length}/${items.length} links ok`);
if (bad.length) { console.error(JSON.stringify(bad, null, 2)); process.exit(1); }

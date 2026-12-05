// Browser flow against a running web (3000) + API (4000, dev auth, mock LLM). Usage: node e2e/flow.mjs [outDir]
import { createRequire } from 'node:module';
import { mkdirSync } from 'node:fs';

const { chromium } = createRequire(import.meta.url)('playwright');

const BASE = process.env.WEB_URL ?? 'http://localhost:3000';
const OUT = process.argv[2] ?? '/tmp/shots';
mkdirSync(OUT, { recursive: true });
const CV = `Jane Doe
jane.doe@example.com  +44 7700 900123
Senior Backend Engineer, 6 years
Skills: Python, TypeScript, Node.js, PostgreSQL, Docker, AWS, REST APIs, CI/CD, Git
Built payment services in Node.js and Postgres. Deployed on AWS with Docker and GitHub Actions. Led a team of 4.`;

let fails = 0;
const ok = (c, m) => { console.log(`${c ? 'PASS' : 'FAIL'}  ${m}`); if (!c) fails++; };

const browser = await chromium.launch();
const ctx = await browser.newContext({ viewport: { width: 1100, height: 800 } });
const page = await ctx.newPage();
const errors = [];
page.on('pageerror', (e) => errors.push(String(e)));
page.on('console', (m) => { if (m.type() === 'error' && !/favicon/.test(m.text())) errors.push(m.text()); });
const email = `e2e-${Date.now()}@example.com`;

await page.goto(BASE);
ok(await page.getByRole('heading', { level: 1 }).isVisible(), 'landing renders');
await page.goto(`${BASE}/dashboard`);
await page.waitForURL('**/sign-in');
ok(true, 'signed-out dashboard redirects to /sign-in');

await page.getByLabel('Email address').fill('not-an-email');
await page.getByRole('button', { name: 'Continue' }).click();
ok(await page.getByText('Enter a valid email address.').isVisible(), 'invalid email rejected');
await page.getByLabel('Email address').fill(email);
await page.getByRole('button', { name: 'Continue' }).click();
await page.waitForURL('**/dashboard');
await page.getByText('You do not have a roadmap yet.').waitFor();
ok(true, 'empty dashboard');

await page.goto(`${BASE}/start`);
await page.getByLabel(/I agree to PathPilot/).check();
await page.getByRole('button', { name: 'Analyse my CV' }).click();
ok(await page.getByText(/Upload a CV file, or paste/).isVisible(), 'empty CV rejected client-side');
await page.getByLabel(/I agree to PathPilot/).uncheck();
await page.getByLabel('…or paste your CV text').fill(CV);
await page.getByRole('button', { name: 'Analyse my CV' }).click();
ok(await page.getByText(/tick the box/).isVisible(), 'consent required');
await page.getByLabel(/I agree to PathPilot/).check();
await page.getByRole('button', { name: 'Analyse my CV' }).click();
await page.waitForURL('**/profile/*');
await page.getByRole('heading', { name: 'Your skills' }).waitFor();
ok(true, 'profile page after upload');
ok(!(await page.content()).includes('jane.doe@example.com'), 'email PII not shown on profile');
await page.getByText(/You already cover/).waitFor();
ok(await page.getByRole('list', { name: 'Skill gaps' }).isVisible(), 'gap chart shows');
await page.screenshot({ path: `${OUT}/profile.png`, fullPage: true });

// edit a skill + save
const firstSelect = page.locator('select[id^="lvl-"]').first();
await firstSelect.selectOption('3');
await page.getByRole('button', { name: 'Save skill changes' }).click();
await page.getByRole('button', { name: 'Save skill changes' }).waitFor({ state: 'detached' });
ok(true, 'skill edit saved');

// validation: hours
await page.getByLabel('Hours per week you can study').fill('1');
await page.getByRole('button', { name: 'Generate my roadmap' }).click();
ok(await page.getByText(/between 3 and 40/).isVisible(), 'hours validated');
await page.getByLabel('Hours per week you can study').fill('10');
await page.getByRole('button', { name: 'Generate my roadmap' }).click();
await page.waitForURL('**/roadmap/*');
await page.getByRole('heading', { name: 'Your plan' }).waitFor({ timeout: 60000 });
ok(true, 'roadmap generated and shown');
await page.screenshot({ path: `${OUT}/roadmap.png`, fullPage: true });

const boxes = page.getByRole('checkbox');
const total = await boxes.count();
ok(total > 5, `tasks rendered (${total})`);
await boxes.first().check();
await page.getByText(new RegExp(`^1/${total} tasks`)).waitFor();
ok(true, 'tick updates progress optimistically');
await page.reload();
await page.getByRole('heading', { name: 'Your plan' }).waitFor();
ok(await page.getByRole('checkbox').first().isChecked(), 'tick persisted after reload');
await page.getByText(/day streak/).waitFor();
ok(true, 'streak shown');
await page.getByRole('checkbox').first().uncheck();
await page.getByText(new RegExp(`^0/${total} tasks`)).waitFor();
ok(true, 'untick works');

// re-plan in place
await page.getByRole('checkbox').first().check();
await page.getByRole('button', { name: /Re-plan/ }).click();
await page.getByRole('heading', { name: 'Building your roadmap' }).waitFor({ timeout: 15000 }).catch(() => undefined); // may finish before we look
await page.getByRole('heading', { name: 'Your plan' }).waitFor({ timeout: 60000 });
ok(true, 're-plan completes');

await page.goto(`${BASE}/dashboard`);
await page.getByRole('link', { name: 'Open roadmap' }).waitFor();
await page.goto(`${BASE}/settings`);
await page.getByLabel('Display name').waitFor();
ok(true, 'hard reload of guarded pages works');
await page.goto(`${BASE}/dashboard`);
await page.getByRole('link', { name: 'Open roadmap' }).waitFor();
ok(true, 'dashboard lists roadmap');
await page.screenshot({ path: `${OUT}/dashboard.png`, fullPage: true });

await page.goto(`${BASE}/settings`);
await page.getByLabel('Display name').fill('Jane');
await page.getByRole('button', { name: 'Save', exact: true }).click();
await page.getByText('Saved.').waitFor();
ok(true, 'settings saved');
await page.getByRole('button', { name: 'Delete my data' }).click();
await page.getByRole('button', { name: 'Yes, delete my data' }).click();
await page.getByText(/were deleted/).waitFor();
await page.goto(`${BASE}/dashboard`);
await page.getByText('You do not have a roadmap yet.').waitFor();
ok(true, 'delete-my-data clears roadmaps');

// someone else's roadmap -> error (the API's 404 is expected in the console)
const errsBefore = errors.length;
await page.goto(`${BASE}/roadmap/00000000-0000-4000-8000-000000000000`);
await page.getByRole('alert').first().waitFor();
ok(true, 'unknown roadmap shows error');

// mobile
const m = await browser.newContext({ viewport: { width: 375, height: 700 } });
const mp = await m.newPage();
await mp.goto(BASE);
const overflow = await mp.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth);
ok(!overflow, 'no horizontal scroll on mobile landing');
await mp.screenshot({ path: `${OUT}/mobile.png` });

await page.goto(`${BASE}/resources`);
await page.getByRole('heading', { name: 'Free resource library' }).waitFor();
await page.locator('ul a[href^="http"]').first().waitFor();
await page.getByLabel('Skill', { exact: true }).first().selectOption({ index: 3 });
ok(true, 'resource library filters');
await page.getByLabel('Title').fill('A great free guide');
await page.getByLabel('Link').fill('https://example.org/guide-' + Date.now());
await page.getByRole('button', { name: 'Suggest' }).click();
await page.getByText(/will be reviewed/).waitFor();
ok(true, 'resource suggestion accepted');

// accessibility: axe-core on key pages
import_axe: {
  const axeSrc = (await import('node:fs')).readFileSync(createRequire(import.meta.url).resolve('axe-core/axe.min.js'), 'utf8');
  for (const path of ['/', '/sign-in', '/resources', '/privacy', '/start', '/dashboard', '/settings']) {
    await page.goto(BASE + path);
    await page.waitForLoadState('networkidle');
    await page.evaluate(axeSrc);
    const res = await page.evaluate(async () => (await window.axe.run(document, { runOnly: ['wcag2a', 'wcag2aa'] })).violations.map((v) => `${v.id} (${v.nodes.length})`));
    ok(res.length === 0, `axe ${path}${res.length ? ': ' + res.join(', ') : ''}`);
  }
}

await page.goto(`${BASE}/privacy`);
ok(await page.getByRole('heading', { level: 1 }).isVisible(), 'privacy page');
const real = errors.filter((e, i) => i < errsBefore || !/status of 404/.test(e));
ok(real.length === 0, `no console/page errors${real.length ? ': ' + real.slice(0, 3).join(' | ') : ''}`);
await browser.close();
console.log(fails ? `\n${fails} FAILED` : '\nALL PASSED');
process.exit(fails ? 1 : 0);

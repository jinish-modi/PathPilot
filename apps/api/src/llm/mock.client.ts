import { CustomGoalSkills, ParsedProfile, Roadmap } from '@pathpilot/shared';
import { CanonSkill, CustomGoalPayload, ParsePayload, PlanPayload } from './payloads';
import { LlmClient, ToolRequest, ToolResponse } from './types';

/**
 * Deterministic offline client. It follows the same contract as the Claude client (JSON out, evidence quotes,
 * resource ids only from the candidate list) so the pipeline, tests and evals run with no API key.
 * It is NOT a stand-in for model quality: eval scores from it say nothing about Claude.
 */
export class MockLlmClient implements LlmClient {
  async callTool(req: ToolRequest): Promise<ToolResponse> {
    let data: unknown;
    switch (req.purpose) {
      case 'parse_cv':
        data = parseCvOffline(req.payload as ParsePayload);
        break;
      case 'custom_goal':
        data = customGoalOffline(req.payload as CustomGoalPayload);
        break;
      default:
        data = planOffline(req.payload as PlanPayload);
    }
    const inChars = req.system.length + (req.cachedContext?.length ?? 0) + req.messages.reduce((s, m) => s + m.content.length, 0);
    return {
      data,
      model: req.tier === 'parse' ? 'mock-parse' : 'mock-plan',
      usage: { inputTokens: Math.ceil(inChars / 4), outputTokens: Math.ceil(JSON.stringify(data).length / 4), cacheReadTokens: 0, cacheWriteTokens: 0 },
    };
  }
}

// ---------------------------------------------------------------- CV parsing
const ACTION = /\b(built|develop(?:ed|ing)?|designed|implemented|deployed|migrated|automated|created|shipped|led|architected|optimi[sz]ed|managed|integrated|wrote|configured|operated|maintained|scaled|reduced|improved|launched)\b/i;
const STRONG = /\b(led|architected|expert|principal|lead|production|scaled|owned|years)\b/i;
const TITLE = /\b(engineer|developer|manager|lead|architect|analyst|intern|consultant|specialist|administrator|devops|sre|scientist|trainee|fresher|student)\b/i;
const SECTION = /^(summary|profile|experience|education|skills|projects|certifications|work experience|technical skills|about)\b/i;

const esc = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
function aliasRegex(alias: string): RegExp {
  return new RegExp(`(^|[^a-z0-9+#.])${esc(alias.toLowerCase())}(?![a-z0-9+#])`, 'i');
}

export function parseCvOffline({ cvText, skills }: ParsePayload): ParsedProfile {
  const lines = cvText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean);
  const out: ParsedProfile['skills'] = [];
  for (const s of skills) {
    const res = (s.aliases.length ? s.aliases : [s.name]).map(aliasRegex);
    const hits = lines.filter((l) => res.some((r) => r.test(l)));
    if (!hits.length) continue;
    const scored = hits.map((l) => ({ l, score: (ACTION.test(l) ? 2 : 0) + (STRONG.test(l) ? 1 : 0) + Math.min(l.length, 200) / 400 }));
    scored.sort((a, b) => b.score - a.score);
    const best = scored[0].l;
    const anyAction = hits.some((l) => ACTION.test(l));
    const anyStrong = hits.some((l) => STRONG.test(l));
    let level = 1;
    if (anyAction) level++;
    if (hits.length >= 3 || (anyStrong && hits.length >= 2)) level++;
    out.push({ slug: s.slug, level: Math.min(3, level), evidence: best.slice(0, 300) });
  }
  return {
    name: guessName(lines),
    currentRole: guessRoles(lines)[0] ?? null,
    yearsExperience: guessYears(cvText),
    roles: guessRoles(lines),
    skills: out,
  };
}

function guessName(lines: string[]): string | null {
  const first = lines[0];
  if (!first) return null;
  if (first.split(/\s+/).length > 5 || !/^[\p{L}][\p{L} .'-]*$/u.test(first) || TITLE.test(first) || SECTION.test(first)) return null;
  return first;
}
function guessRoles(lines: string[]): string[] {
  const seen = new Set<string>();
  for (const l of lines) {
    if (/^[-•*]/.test(l) || l.length > 100 || !TITLE.test(l)) continue;
    const title = l.split(/[|@,–—]| at | - /)[0].replace(/\b(19|20)\d{2}.*$/, '').trim();
    if (title.length >= 3 && title.length <= 60) seen.add(title);
  }
  return [...seen].slice(0, 6);
}
function guessYears(text: string): number {
  const explicit = [...text.matchAll(/(\d{1,2})\s*\+?\s*years?/gi)].map((m) => Number(m[1])).filter((n) => n > 0 && n <= 45);
  if (explicit.length) return Math.max(...explicit);
  const now = new Date().getFullYear();
  const ranges = [...text.matchAll(/\b((?:19|20)\d{2})\s*(?:-|–|—|to)\s*((?:19|20)\d{2}|present|current|now)\b/gi)];
  if (!ranges.length) return 0;
  const starts = ranges.map((m) => Number(m[1]));
  const ends = ranges.map((m) => (/^\d/.test(m[2]) ? Number(m[2]) : now));
  return Math.max(0, Math.min(45, Math.max(...ends) - Math.min(...starts)));
}

// ---------------------------------------------------------------- custom goals
const CATEGORY_HINTS: [RegExp, string][] = [
  [/secur|compliance|soc\b|pentest|threat/, 'security'],
  [/cloud|devops|infra|platform|sre|reliab/, 'cloud'],
  [/\bai\b|ml\b|llm|machine|prompt|rag|agent/, 'ai'],
  [/sales|market|growth|gtm|revenue|crm|outbound/, 'gtm'],
  [/customer|solution|support|consult|deploy|implement/, 'fde'],
  [/lead|manager|architect|principal|staff/, 'lead'],
  [/backend|api|server|microservice|database/, 'backend'],
  [/data|analytic|etl|warehouse/, 'ai'],
];
const PADDING = ['git', 'python', 'sql', 'typescript', 'rest-api-design', 'testing', 'docker', 'bash-linux', 'ci-cd', 'postgres'];

export function customGoalOffline({ goal, skills }: CustomGoalPayload): CustomGoalSkills {
  const words = goal.toLowerCase().split(/[^a-z0-9+#]+/).filter((w) => w.length >= 3);
  const cats = new Set(CATEGORY_HINTS.filter(([re]) => re.test(goal.toLowerCase())).map(([, c]) => c));
  const scored = skills.map((s: CanonSkill) => {
    const hay = `${s.name} ${s.slug} ${s.aliases.join(' ')}`.toLowerCase();
    let score = words.reduce((n, w) => n + (hay.includes(w) ? 2 : 0), 0);
    if (cats.has(s.category)) score += 1;
    if (/data/.test(goal.toLowerCase()) && ['sql', 'python', 'data-pipelines', 'analytics-reporting'].includes(s.slug)) score += 2;
    return { s, score };
  });
  scored.sort((a, b) => b.score - a.score || a.s.slug.localeCompare(b.s.slug));
  const chosen = scored.filter((x) => x.score > 0).slice(0, 10).map((x) => x.s.slug);
  for (const p of PADDING) {
    if (chosen.length >= 8) break;
    if (!chosen.includes(p) && skills.some((s) => s.slug === p)) chosen.push(p);
  }
  return {
    skills: chosen.slice(0, 12).map((slug, i) => ({ slug, requiredLevel: i < 4 ? 3 : 2, weight: i < 3 ? 3 : i < 6 ? 2 : 1 })),
  };
}

// ---------------------------------------------------------------- planning
const trunc = (s: string, n: number) => (s.length <= n ? s : `${s.slice(0, n - 1).trimEnd()}…`);
const HAVE_WORDS = ['no evidence of', 'only basic', 'working-level', 'strong'];

export function planOffline(p: PlanPayload): Roadmap {
  const gaps = p.gaps.length ? p.gaps : [{ slug: 'practice', name: 'hands-on practice', have: 0, need: 2, weight: 1 }];
  const nPhases = p.totalWeeks >= 12 ? 4 : 3;
  const base = Math.floor(p.totalWeeks / nPhases);
  const extra = p.totalWeeks % nPhases;
  const weeksPer = Array.from({ length: nPhases }, (_, i) => base + (i < extra ? 1 : 0));

  // contiguous chunks of the priority-sorted gaps: biggest gaps land in the earliest phases
  const chunk = Math.max(1, Math.ceil(gaps.length / nPhases));
  const phaseGaps = Array.from({ length: nPhases }, (_, i) => {
    const slice = gaps.slice(i * chunk, (i + 1) * chunk);
    return slice.length ? slice : [gaps[gaps.length - 1]];
  });

  // per-skill resource queues with remaining hours, so one course spans several weeks as consecutive parts
  type Q = { id: string; title: string; remaining: number; part: number };
  const queues = new Map<string, Q[]>();
  for (const c of [...p.candidates].sort((a, b) => a.level - b.level || a.title.localeCompare(b.title))) {
    const q = queues.get(c.skill) ?? [];
    q.push({ id: c.id, title: c.title, remaining: c.hours, part: 0 });
    queues.set(c.skill, q);
  }

  // 2-5 tasks a week, none above the schema's 10h cap (40h / 5 tasks = 8h)
  const tasksPerWeek = Math.min(5, Math.max(2, Math.ceil(p.hoursPerWeek / 6)));
  let weekNo = p.firstWeek;
  const phases: Roadmap['phases'] = phaseGaps.map((pg, pi) => {
    const weeks = Array.from({ length: weeksPer[pi] }, (_, wi) => {
      const picks = Array.from({ length: tasksPerWeek }, (_, k) => pg[(wi * tasksPerWeek + k) % pg.length]);
      const share = Math.max(0.5, Math.floor((p.hoursPerWeek / tasksPerWeek) * 2) / 2);
      const tasks = picks.map((g) => {
        const q = queues.get(g.slug);
        while (q && q.length && q[0].remaining < 0.5) q.shift();
        const why = trunc(`Your CV shows ${HAVE_WORDS[g.have]} ${g.name}; ${p.roleTitle} needs level ${g.need}.`, 160);
        if (q && q.length) {
          const r = q[0];
          const hours = Math.min(share, Math.max(0.5, Math.floor(r.remaining * 2) / 2));
          r.remaining -= hours;
          r.part += 1;
          return { title: trunc(`${g.name}: ${r.title}${r.part > 1 || r.remaining >= 0.5 ? ` (part ${r.part})` : ''}`, 120), why, estHours: hours, resourceId: r.id };
        }
        return { title: trunc(`${g.name}: small self-directed exercise`, 120), why, estHours: share, resourceId: null };
      });
      const names = [...new Set(picks.map((g) => g.name))].slice(0, 2);
      const w = { week: weekNo, focus: `Focus on ${names.join(' and ')}`, tasks };
      weekNo += 1;
      return w;
    });
    const names = pg.slice(0, 2).map((g) => g.name);
    return {
      title: `Phase ${pi + 1}: ${names.join(' and ')}`,
      goal: trunc(`Close the gap in ${names.join(' and ')} so you can show it in practice.`, 200),
      weeks,
      project: {
        title: trunc(`${names[0]} portfolio project`, 100),
        brief: trunc(`Build a small, public project that uses ${names.join(' and ')} the way a ${p.roleTitle} would. Write a short README that explains the choices you made.`, 400),
        acceptance: ['Runs from a clean checkout with one command', 'README explains the problem and the design', `Demonstrates ${names[0]} with a real example`],
      },
    };
  });

  const top = gaps.slice(0, 3).map((g) => g.name);
  return {
    summary: trunc(`A ${p.totalWeeks}-week plan from ${p.profile.currentRole ?? 'where you are now'} to ${p.roleTitle}, starting with ${top.join(', ')}.`, 400),
    totalWeeks: p.totalWeeks,
    phases,
  };
}

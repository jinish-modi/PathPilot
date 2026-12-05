import { Inject, Injectable, Logger } from '@nestjs/common';
import { CustomGoalSkills, ParsedProfile, Roadmap, validateRoadmapSemantics } from '@pathpilot/shared';
import { zodToJsonSchema } from 'zod-to-json-schema';
import { ZodTypeAny } from 'zod';
import { AppConfig, CONFIG } from '../config/config';
import { PrismaService } from '../prisma/prisma.service';
import { CanonSkill, CustomGoalPayload, ParsePayload, PlanPayload } from './payloads';
import { costUsd } from './pricing';
import { fill, loadPrompt } from './prompts';
import { sanitizeParsed } from './sanitize';
import { LLM_CLIENT, LlmClient, LlmOutputError, Purpose, ToolRequest, ToolResponse } from './types';

function jsonSchema(schema: ZodTypeAny): Record<string, unknown> {
  const s = zodToJsonSchema(schema, { $refStrategy: 'none', target: 'jsonSchema7' }) as Record<string, unknown>;
  delete s.$schema;
  return s;
}

export interface PlanInput extends Omit<PlanPayload, 'firstWeek'> {
  roadmapId?: string;
  candidateIds: Set<string>;
  profileJson: string;
  rolesGoalText: string;
  gapsText: string;
  resourcesText: string;
  replan?: { doneText: string };
}
export interface PlanResult {
  roadmap: Roadmap;
  /** true when the first answer failed validation and the repair call fixed it */
  repaired: boolean;
  promptVersion: string;
}

@Injectable()
export class LlmService {
  private readonly log = new Logger(LlmService.name);

  constructor(
    @Inject(LLM_CLIENT) private readonly client: LlmClient,
    @Inject(CONFIG) private readonly cfg: AppConfig,
    private readonly prisma: PrismaService,
  ) {}

  /** Haiku: CV text in, validated + evidence-checked profile out. */
  async parseCv(cvText: string, skills: CanonSkill[]): Promise<ParsedProfile> {
    const prompt = loadPrompt('parse-cv');
    const canonical = new Set(skills.map((s) => s.slug));
    const base: Omit<ToolRequest, 'messages'> = {
      purpose: 'parse_cv',
      tier: 'parse',
      system: prompt.body,
      cachedContext: `Canonical skill list (slug: name):\n${skills.map((s) => `${s.slug}: ${s.name}`).join('\n')}`,
      tool: { name: 'submit_profile', description: 'Submit the structured profile extracted from the CV.', schema: jsonSchema(ParsedProfile) },
      maxTokens: 4000,
      payload: { cvText, skills } satisfies ParsePayload,
    };
    const user = `<cv>\n${cvText}\n</cv>`;
    const parsed = await this.callValidated<ParsedProfile>(base, [{ role: 'user', content: user }], ParsedProfile);
    return sanitizeParsed(parsed, canonical, cvText);
  }

  /** Haiku: free-text goal -> 8-12 required skills from the canonical list. */
  async proposeCustomSkills(goal: string, skills: CanonSkill[], roadmapId?: string): Promise<CustomGoalSkills> {
    const prompt = loadPrompt('custom-goal');
    const canonical = new Set(skills.map((s) => s.slug));
    const req: Omit<ToolRequest, 'messages'> = {
      purpose: 'custom_goal',
      tier: 'parse',
      system: prompt.body,
      cachedContext: `Canonical skill list (slug: name):\n${skills.map((s) => `${s.slug}: ${s.name}`).join('\n')}`,
      tool: { name: 'submit_goal_skills', description: 'Submit the skills required for the goal.', schema: jsonSchema(CustomGoalSkills) },
      maxTokens: 1500,
      payload: { goal, skills } satisfies CustomGoalPayload,
    };
    const out = await this.callValidated<CustomGoalSkills>(req, [{ role: 'user', content: `Goal: ${goal}` }], CustomGoalSkills, roadmapId);
    const seen = new Set<string>();
    const kept = out.skills.filter((s) => canonical.has(s.slug) && !seen.has(s.slug) && seen.add(s.slug));
    if (kept.length < 3) throw new LlmOutputError('Goal mapped to too few known skills');
    return { skills: kept };
  }

  /** Sonnet: write the plan, validate, and repair once on failure. Throws LlmOutputError after a second failure. */
  async planRoadmap(input: PlanInput): Promise<PlanResult> {
    const prompt = loadPrompt('plan-roadmap');
    const system = fill(prompt.body, { hoursPerWeek: input.hoursPerWeek, totalWeeks: input.totalWeeks, firstWeek: 1, lastWeek: input.totalWeeks });
    const req: Omit<ToolRequest, 'messages'> = {
      purpose: input.replan ? 'replan_roadmap' : 'plan_roadmap',
      tier: 'plan',
      system,
      tool: { name: 'submit_roadmap', description: 'Submit the finished roadmap.', schema: jsonSchema(Roadmap) },
      maxTokens: 12000,
      payload: { ...input, firstWeek: 1 } satisfies PlanPayload,
    };
    const user = [
      `<profile>\n${input.profileJson}\n</profile>`,
      `<goal>\n${input.rolesGoalText}\n</goal>`,
      `<gaps>\n${input.gapsText}\n</gaps>`,
      input.replan ? `<progress>\n${input.replan.doneText}\nPlan only the remaining work. Week numbers start at 1 from today.\n</progress>` : '',
      `<resources>\n${input.resourcesText}\n</resources>`,
    ].filter(Boolean).join('\n\n');

    const ctx = { candidateIds: input.candidateIds, hoursPerWeek: input.hoursPerWeek, totalWeeks: input.totalWeeks };
    const check = (data: unknown): { plan?: Roadmap; errors: string[] } => {
      const r = Roadmap.safeParse(data);
      if (!r.success) return { errors: r.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
      const errors = validateRoadmapSemantics(r.data, ctx);
      return errors.length ? { errors } : { plan: r.data, errors: [] };
    };

    const first = await this.call(req, [{ role: 'user', content: user }], input.roadmapId);
    const a = check(first.data);
    if (a.plan) return { roadmap: a.plan, repaired: false, promptVersion: prompt.id };

    this.log.warn(`plan validation failed (${a.errors.length} errors); asking for one repair`);
    const repairMsg = `Your plan failed validation:\n${a.errors.slice(0, 20).map((e) => `- ${e}`).join('\n')}\nFix every problem and call submit_roadmap again with the complete corrected plan.`;
    const second = await this.call(
      req,
      [
        { role: 'user', content: user },
        { role: 'assistant', content: JSON.stringify(first.data).slice(0, 60_000) },
        { role: 'user', content: repairMsg },
      ],
      input.roadmapId,
    );
    const b = check(second.data);
    if (b.plan) return { roadmap: b.plan, repaired: true, promptVersion: prompt.id };
    throw new LlmOutputError('The plan failed validation twice', b.errors);
  }

  // ------------------------------------------------------------------ plumbing
  private async callValidated<T>(req: Omit<ToolRequest, 'messages'>, messages: ToolRequest['messages'], schema: ZodTypeAny, roadmapId?: string): Promise<T> {
    const first = await this.call(req, messages, roadmapId);
    const a = schema.safeParse(first.data);
    if (a.success) return a.data as T;
    const errs = a.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`);
    const second = await this.call(
      req,
      [...messages, { role: 'assistant', content: JSON.stringify(first.data).slice(0, 30_000) }, { role: 'user', content: `That output failed validation:\n${errs.slice(0, 15).map((e) => `- ${e}`).join('\n')}\nCall ${req.tool.name} again with a corrected answer.` }],
      roadmapId,
    );
    const b = schema.safeParse(second.data);
    if (b.success) return b.data as T;
    throw new LlmOutputError(`${req.purpose} output failed validation twice`, b.error.issues.map((i) => i.message));
  }

  /** One model call with timing and llm_calls logging. Only counts and cost are stored, never CV or prompt text. */
  private async call(req: Omit<ToolRequest, 'messages'>, messages: ToolRequest['messages'], roadmapId?: string): Promise<ToolResponse> {
    const started = Date.now();
    let res: ToolResponse | undefined;
    try {
      res = await this.client.callTool({ ...req, messages });
      return res;
    } finally {
      await this.record(req.purpose, res, Date.now() - started, roadmapId);
    }
  }

  private async record(purpose: Purpose, res: ToolResponse | undefined, latencyMs: number, roadmapId?: string) {
    try {
      const model = res?.model ?? (purpose === 'parse_cv' || purpose === 'custom_goal' ? this.cfg.LLM_PARSE_MODEL : this.cfg.LLM_PLAN_MODEL);
      const u = res?.usage ?? { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 };
      await this.prisma.llmCall.create({
        data: {
          purpose,
          model,
          inputTokens: u.inputTokens,
          outputTokens: u.outputTokens,
          cacheReadTokens: u.cacheReadTokens,
          costUsd: costUsd(model, u, this.cfg.LLM_PRICING),
          latencyMs,
          ok: Boolean(res),
          roadmapId: roadmapId ?? null,
        },
      });
    } catch (e) {
      this.log.error(`failed to log llm call: ${(e as Error).message}`); // logging must never break a request
    }
  }
}

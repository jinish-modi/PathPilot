import { z } from 'zod';

/** 0 = none, 1 = basic, 2 = working, 3 = strong. */
export const SkillLevel = z.number().int().min(0).max(3);

export const ParsedSkill = z.object({
  slug: z.string().min(1),
  level: SkillLevel,
  /** The CV line that proves the skill. Empty only when the user added it by hand. */
  evidence: z.string().max(400),
});
export type ParsedSkill = z.infer<typeof ParsedSkill>;

export const ParsedProfile = z.object({
  name: z.string().nullable(),
  currentRole: z.string().nullable(),
  yearsExperience: z.number().min(0).max(60),
  roles: z.array(z.string()).max(20),
  skills: z.array(ParsedSkill).max(120),
});
export type ParsedProfile = z.infer<typeof ParsedProfile>;

export const CustomGoalSkills = z.object({
  skills: z
    .array(z.object({ slug: z.string(), requiredLevel: z.number().int().min(1).max(3), weight: z.number().min(0.1).max(5) }))
    .min(8)
    .max(12),
});
export type CustomGoalSkills = z.infer<typeof CustomGoalSkills>;

// ---- Roadmap output schema (what Claude must return through submit_roadmap) ----
export const Task = z.object({
  title: z.string().min(1).max(120),
  why: z.string().min(1).max(160),
  estHours: z.number().min(0.5).max(10),
  resourceId: z.string().uuid().nullable(),
});
export const Week = z.object({
  week: z.number().int().min(1),
  focus: z.string().min(1),
  tasks: z.array(Task).min(2).max(5),
});
export const Phase = z.object({
  title: z.string().min(1),
  goal: z.string().min(1),
  weeks: z.array(Week).min(2),
  project: z.object({
    title: z.string().min(1),
    brief: z.string().min(1),
    acceptance: z.array(z.string()).max(4),
  }),
});
export const Roadmap = z.object({
  summary: z.string().min(1),
  totalWeeks: z.number().int().min(8).max(16),
  phases: z.array(Phase).min(3).max(4),
});
export type Roadmap = z.infer<typeof Roadmap>;

// ---- API request bodies ----
export const PatchProfileBody = z.object({
  skills: z.array(z.object({ slug: z.string().min(1), level: SkillLevel })).max(120),
  currentRole: z.string().max(120).nullable().optional(),
  yearsExperience: z.number().min(0).max(60).optional(),
});
export type PatchProfileBody = z.infer<typeof PatchProfileBody>;

export const CreateRoadmapBody = z
  .object({
    profileId: z.string().uuid(),
    roleSlug: z.string().min(1).max(60).optional(),
    customGoal: z.string().min(3).max(120).optional(),
    hoursPerWeek: z.number().int().min(3).max(40),
  })
  .refine((b) => Boolean(b.roleSlug) !== Boolean(b.customGoal), {
    message: 'Provide exactly one of roleSlug or customGoal',
  });
export type CreateRoadmapBody = z.infer<typeof CreateRoadmapBody>;

export const PatchTaskBody = z.object({ done: z.boolean() });
export const SuggestResourceBody = z.object({
  title: z.string().min(3).max(160),
  url: z.string().url().max(500),
  skill: z.string().max(60).optional(),
  note: z.string().max(400).optional(),
});

export type SuggestResourceBody = z.infer<typeof SuggestResourceBody>;

export type RoadmapStatus = 'queued' | 'ready' | 'failed';

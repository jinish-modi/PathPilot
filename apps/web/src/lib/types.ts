export type Level = 0 | 1 | 2 | 3;

export interface Me { id: string; email: string; name: string | null; timezone: string; nudgeOptIn: boolean; isAdmin: boolean }
export interface SkillRef { slug: string; name: string; category: string }
export interface RoleView { slug: string; title: string; description: string; skills: { slug: string; name: string; requiredLevel: number; weight: number }[] }
export interface ProfileView {
  id: string; name: string | null; currentRole: string | null; yearsExperience: number; roles: string[];
  skills: { slug: string; name: string; level: number; evidence: string }[]; createdAt: string; reused: boolean;
}
export interface Gap { skillSlug: string; skillName: string; have: number; need: number; weight: number; priority?: number; evidence: string | null }
export interface GapPreview { role: { slug: string; title: string }; readiness: number; gaps: Gap[]; items: Gap[] }

export interface ResourceRef { id: string; title: string; url: string; provider: string; type: string; level: number; estHours: number; free: boolean }
export interface TaskView { id: string; week: number; order: number; title: string; why: string; estHours: number; done: boolean; doneAt: string | null; resource: ResourceRef | null }
export interface PhaseView { id: string; order: number; title: string; goal: string; project: { title: string; brief: string; acceptance: string[] }; tasks: TaskView[] }
export interface RoadmapView {
  id: string; profileId: string; status: 'queued' | 'ready' | 'failed'; stage: string | null; error: string | null;
  roleSlug: string | null; roleTitle: string | null; customGoal: string | null; hoursPerWeek: number; totalWeeks: number | null;
  readiness: number | null; summary: string | null; version: number; startDate: string; currentWeek: number | null; weeksBehind: number;
  progress: { done: number; total: number; percent: number }; gaps: Gap[]; phases: PhaseView[];
}
export interface RoadmapListItem { id: string; status: string; roleTitle: string | null; hoursPerWeek: number; totalWeeks: number | null; readiness: number | null; createdAt: string; progress: { done: number; total: number; percent: number } }
export interface ProgressView {
  roadmapId: string | null; roleTitle: string | null; percent: number; done: number; total: number; streak: number;
  currentWeek: number | null; totalWeeks: number | null; weeksBehind: number;
  thisWeek: { id: string; title: string; estHours: number; done: boolean; resourceUrl: string | null; resourceTitle: string | null }[];
}
export interface LlmStats {
  days: number; totals: { calls: number; errors: number; costUsd: number };
  costPerRoadmap: { count: number; avgUsd: number; maxUsd: number };
  byPurpose: { purpose: string; calls: number; errors: number; costUsd: number; avgLatencyMs: number; p95LatencyMs: number; inputTokens: number; outputTokens: number; cacheReadTokens: number }[];
}

export interface ResourceItem extends ResourceRef { description: string; skills: string[] }

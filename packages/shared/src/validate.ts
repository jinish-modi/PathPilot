import { Roadmap } from './schemas';

export const HOURS_TOLERANCE = 1.1;

export interface ValidationContext {
  candidateIds: Set<string>;
  hoursPerWeek: number;
  totalWeeks: number;
}

/** Semantic checks that run after the Zod schema passes. Returns human-readable errors for the repair call. */
export function validateRoadmapSemantics(plan: Roadmap, ctx: ValidationContext): string[] {
  const errors: string[] = [];
  if (plan.totalWeeks !== ctx.totalWeeks) {
    errors.push(`totalWeeks must be exactly ${ctx.totalWeeks}, got ${plan.totalWeeks}.`);
  }
  let expectedWeek = 1;
  for (const [pi, phase] of plan.phases.entries()) {
    for (const wk of phase.weeks) {
      if (wk.week !== expectedWeek) {
        errors.push(`Phase ${pi + 1}: week numbers must run 1..${ctx.totalWeeks} in order without gaps; expected week ${expectedWeek}, got ${wk.week}.`);
      }
      expectedWeek = wk.week + 1;
      const hours = wk.tasks.reduce((s, t) => s + t.estHours, 0);
      if (hours > ctx.hoursPerWeek * HOURS_TOLERANCE + 1e-9) {
        errors.push(`Week ${wk.week} totals ${round(hours)}h but the budget is ${ctx.hoursPerWeek}h (max ${round(ctx.hoursPerWeek * HOURS_TOLERANCE)}h).`);
      }
      for (const t of wk.tasks) {
        if (t.resourceId && !ctx.candidateIds.has(t.resourceId)) {
          errors.push(`Week ${wk.week}: resourceId ${t.resourceId} is not in the candidate list. Use only listed ids or null.`);
        }
      }
    }
  }
  if (expectedWeek - 1 !== ctx.totalWeeks) {
    errors.push(`The phases cover ${expectedWeek - 1} weeks but totalWeeks is ${ctx.totalWeeks}.`);
  }
  return errors;
}

const round = (n: number) => Math.round(n * 10) / 10;

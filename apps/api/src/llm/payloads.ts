import { ParsedProfile } from '@pathpilot/shared';

export interface CanonSkill {
  slug: string;
  name: string;
  category: string;
  aliases: string[];
}
export interface ParsePayload {
  cvText: string;
  skills: CanonSkill[];
}
export interface CustomGoalPayload {
  goal: string;
  skills: CanonSkill[];
}
export interface PlanGap {
  slug: string;
  name: string;
  have: number;
  need: number;
  weight: number;
}
export interface PlanCandidate {
  id: string;
  title: string;
  skill: string;
  level: number;
  hours: number;
}
export interface PlanPayload {
  roleTitle: string;
  hoursPerWeek: number;
  totalWeeks: number;
  firstWeek: number;
  gaps: PlanGap[];
  candidates: PlanCandidate[];
  profile: ParsedProfile;
}

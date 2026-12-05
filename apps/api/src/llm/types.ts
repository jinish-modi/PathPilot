export type Tier = 'parse' | 'plan';
export type Purpose = 'parse_cv' | 'custom_goal' | 'plan_roadmap' | 'replan_roadmap';

export interface ToolRequest {
  purpose: Purpose;
  tier: Tier;
  /** Stable instructions; marked for prompt caching. */
  system: string;
  /** Large repeated context (canonical skill list); also cached. */
  cachedContext?: string;
  messages: { role: 'user' | 'assistant'; content: string }[];
  tool: { name: string; description: string; schema: Record<string, unknown> };
  maxTokens: number;
  /** Structured form of the request. Real clients ignore it; the offline client plans from it. */
  payload: unknown;
}

export interface Usage {
  inputTokens: number;
  outputTokens: number;
  cacheReadTokens: number;
  cacheWriteTokens: number;
}

export interface ToolResponse {
  data: unknown;
  usage: Usage;
  model: string;
}

export interface LlmClient {
  callTool(req: ToolRequest): Promise<ToolResponse>;
}
export const LLM_CLIENT = Symbol('LLM_CLIENT');

export class LlmOutputError extends Error {
  constructor(message: string, public readonly details: string[] = []) {
    super(message);
    this.name = 'LlmOutputError';
  }
}

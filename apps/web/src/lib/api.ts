import type { CreateRoadmapBody, PatchProfileBody, SuggestResourceBody } from '@pathpilot/shared';
import type { GapPreview, LlmStats, Me, ProfileView, ProgressView, RoadmapListItem, ResourceItem, RoadmapView, RoleView, SkillRef } from './types';

export const API_URL = (process.env.NEXT_PUBLIC_API_URL ?? 'http://localhost:4000/api/v1').replace(/\/$/, '');

export class ApiError extends Error {
  constructor(public status: number, message: string, public body?: unknown) {
    super(message);
    this.name = 'ApiError';
  }
}

export type HeaderProvider = () => Promise<Record<string, string>>;

/** Pull a readable sentence out of a Nest error body. */
export function errorMessage(status: number, body: unknown): string {
  const b = body as { message?: string | string[]; issues?: { path: string; message: string }[] } | null;
  if (b?.issues?.length) return b.issues.map((i) => (i.path ? `${i.path}: ${i.message}` : i.message)).join('; ');
  if (typeof b?.message === 'string') return b.message;
  if (Array.isArray(b?.message)) return b.message.join('; ');
  if (status === 401) return 'Please sign in again.';
  if (status === 429) return 'Too many requests. Please try again later.';
  if (status >= 500) return 'Something went wrong on our side. Please try again.';
  return `Request failed (${status}).`;
}

export function createApi(headers: HeaderProvider) {
  async function req<T>(method: string, path: string, opts: { json?: unknown; form?: FormData } = {}): Promise<T> {
    const h: Record<string, string> = { ...(await headers().catch(() => ({}))) };
    let body: BodyInit | undefined;
    if (opts.form) body = opts.form;
    else if (opts.json !== undefined) {
      h['content-type'] = 'application/json';
      body = JSON.stringify(opts.json);
    }
    let res: Response;
    try {
      res = await fetch(`${API_URL}${path}`, { method, headers: h, body, cache: 'no-store' });
    } catch {
      throw new ApiError(0, "Can't reach PathPilot right now. Check your connection and try again.");
    }
    const text = await res.text();
    let parsed: unknown = null;
    try { parsed = text ? JSON.parse(text) : null; } catch { /* non-JSON error page */ }
    if (!res.ok) throw new ApiError(res.status, errorMessage(res.status, parsed), parsed);
    return parsed as T;
  }

  return {
    me: () => req<Me>('GET', '/me'),
    patchMe: (b: Partial<Pick<Me, 'name' | 'timezone' | 'nudgeOptIn'>>) => req<Me>('PATCH', '/me', { json: b }),
    progress: () => req<ProgressView>('GET', '/me/progress'),
    deleteData: () => req<{ deleted: Record<string, number> }>('DELETE', '/me/data'),
    deleteAccount: () => req<{ deleted: boolean }>('DELETE', '/me'),
    roles: () => req<RoleView[]>('GET', '/roles'),
    skills: () => req<SkillRef[]>('GET', '/skills'),
    createProfile: (input: { file?: File; text?: string }) => {
      if (input.file) {
        const f = new FormData();
        f.append('file', input.file);
        return req<ProfileView>('POST', '/profiles', { form: f });
      }
      return req<ProfileView>('POST', '/profiles', { json: { text: input.text } });
    },
    getProfile: (id: string) => req<ProfileView>('GET', `/profiles/${id}`),
    patchProfile: (id: string, b: PatchProfileBody) => req<ProfileView>('PATCH', `/profiles/${id}`, { json: b }),
    gaps: (id: string, role: string) => req<GapPreview>('GET', `/profiles/${id}/gaps?role=${encodeURIComponent(role)}`),
    createRoadmap: (b: CreateRoadmapBody) => req<{ id: string; jobId: string | null; status: string; duplicate: boolean }>('POST', '/roadmaps', { json: b }),
    getRoadmap: (id: string) => req<RoadmapView>('GET', `/roadmaps/${id}`),
    listRoadmaps: () => req<RoadmapListItem[]>('GET', '/roadmaps'),
    replan: (id: string) => req<{ id: string; status: string }>('POST', `/roadmaps/${id}/replan`),
    setTask: (id: string, done: boolean) => req<{ id: string; done: boolean; progress: { done: number; total: number; percent: number }; streak: number }>('PATCH', `/tasks/${id}`, { json: { done } }),
    resources: (q: { skill?: string; level?: number }) => {
      const p = new URLSearchParams();
      if (q.skill) p.set('skill', q.skill);
      if (q.level) p.set('level', String(q.level));
      p.set('limit', '100');
      return req<ResourceItem[]>('GET', `/resources?${p}`);
    },
    suggestResource: (b: SuggestResourceBody) => req<{ status: 'pending' | 'exists'; id: string }>('POST', '/resources/suggest', { json: b }),
    llmStats: (days = 7) => req<LlmStats>('GET', `/admin/llm-stats?days=${days}`),
  };
}
export type Api = ReturnType<typeof createApi>;

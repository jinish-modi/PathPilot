export interface NudgeTask {
  title: string;
  estHours: number;
  resourceTitle?: string | null;
  resourceUrl?: string | null;
}
export interface NudgeInput {
  name: string | null;
  roleTitle: string;
  week: number;
  totalWeeks: number;
  tasks: NudgeTask[];
  appUrl: string;
  roadmapId: string;
  streak: number;
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]!);

export function buildNudgeEmail(i: NudgeInput): { subject: string; text: string; html: string } {
  const hello = i.name ? `Hi ${i.name.split(' ')[0]}` : 'Hi';
  const link = `${i.appUrl.replace(/\/$/, '')}/roadmap/${i.roadmapId}`;
  const open = i.tasks.length;
  const subject = open === 0 ? `Week ${i.week} is done: nice work` : `Your week ${i.week} plan: ${open} task${open === 1 ? '' : 's'} to go`;
  const lines = i.tasks.map((t) => `- ${t.title} (${t.estHours}h)${t.resourceUrl ? `: ${t.resourceUrl}` : ''}`);
  const text = [
    `${hello},`,
    '',
    open === 0
      ? `You finished everything planned for week ${i.week} of ${i.totalWeeks} on your ${i.roleTitle} path.`
      : `Week ${i.week} of ${i.totalWeeks} on your ${i.roleTitle} path. Here is what's open:`,
    ...lines,
    '',
    i.streak > 0 ? `Current streak: ${i.streak} day${i.streak === 1 ? '' : 's'}.` : 'A small task today restarts your streak.',
    `Open your plan: ${link}`,
    '',
    'You get this email because you opted in to weekly nudges. Turn it off any time in the app.',
  ].join('\n');
  const html = `<p>${esc(hello)},</p><p>${
    open === 0
      ? `You finished everything planned for week ${i.week} of ${i.totalWeeks} on your ${esc(i.roleTitle)} path.`
      : `Week ${i.week} of ${i.totalWeeks} on your ${esc(i.roleTitle)} path. Here is what's open:`
  }</p><ul>${i.tasks
    .map((t) => `<li>${esc(t.title)} (${t.estHours}h)${t.resourceUrl ? ` · <a href="${esc(t.resourceUrl)}">${esc(t.resourceTitle ?? 'resource')}</a>` : ''}</li>`)
    .join('')}</ul><p>${i.streak > 0 ? `Current streak: ${i.streak} day${i.streak === 1 ? '' : 's'}.` : 'A small task today restarts your streak.'}</p><p><a href="${esc(link)}">Open your plan</a></p><p style="color:#666;font-size:12px">You get this email because you opted in to weekly nudges.</p>`;
  return { subject, text, html };
}

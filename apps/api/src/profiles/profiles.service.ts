import { BadRequestException, Inject, Injectable, NotFoundException } from '@nestjs/common';
import Redis from 'ioredis';
import { ParsedProfile, PatchProfileBody, stripPii } from '@pathpilot/shared';
import { z } from 'zod';
import { decrypt, deriveKey, encrypt, normalizeText, sha256 } from '../common/crypto';
import { tooMany } from '../common/http';
import { AppConfig, CONFIG } from '../config/config';
import { GapsService } from '../gaps/gaps.service';
import { GoalsService } from '../goals/goals.service';
import { LlmService } from '../llm/llm.service';
import { PrismaService } from '../prisma/prisma.service';
import { REDIS } from '../redis/redis.module';
import { extractFromFile, validateText } from './extract';

export interface ProfileView {
  id: string;
  name: string | null;
  currentRole: string | null;
  yearsExperience: number;
  roles: string[];
  skills: { slug: string; name: string; level: number; evidence: string }[];
  createdAt: Date;
  reused: boolean;
}

const PROFILES_PER_DAY = 20;

@Injectable()
export class ProfilesService {
  private readonly key: Buffer;
  constructor(
    private readonly prisma: PrismaService,
    private readonly llm: LlmService,
    private readonly goals: GoalsService,
    private readonly gaps: GapsService,
    @Inject(CONFIG) cfg: AppConfig,
    @Inject(REDIS) private readonly redis: Redis,
  ) {
    this.key = deriveKey(cfg.ENCRYPTION_KEY);
  }

  async create(userId: string, input: { file?: { buffer: Buffer; originalname: string }; text?: string }): Promise<ProfileView> {
    if (!input.file && !input.text) throw new BadRequestException('Send a CV file or the CV as text.');
    // Extract first: a bad file should fail fast without counting against the daily limit.
    const extracted = input.file ? await extractFromFile(input.file) : validateText(input.text!);
    const text = stripPii(extracted); // contact details never reach the model or the database
    const cvHash = sha256(normalizeText(text));

    const existing = await this.prisma.profile.findUnique({ where: { userId_cvHash: { userId, cvHash } } });
    if (existing) return this.view(existing, true);

    await this.limit(userId);
    const canon = await this.goals.canonSkills();
    if (!canon.length) throw new BadRequestException('Skills catalogue is empty; run the seed first.');
    const parsed = await this.llm.parseCv(text, canon);

    try {
      const row = await this.prisma.profile.create({
        data: { userId, cvHash, cvText: encrypt(text, this.key), parsedJson: parsed as object, yearsExperience: parsed.yearsExperience, currentRole: parsed.currentRole },
      });
      return this.view(row, false);
    } catch (e: any) {
      if (e?.code === 'P2002') {
        const dup = await this.prisma.profile.findUniqueOrThrow({ where: { userId_cvHash: { userId, cvHash } } });
        return this.view(dup, true);
      }
      throw e;
    }
  }

  async get(userId: string, id: string): Promise<ProfileView> {
    return this.view(await this.owned(userId, id), true);
  }

  async patch(userId: string, id: string, body: z.infer<typeof PatchProfileBody>): Promise<ProfileView> {
    const row = await this.owned(userId, id);
    const parsed = row.parsedJson as unknown as ParsedProfile;
    const canon = new Set((await this.goals.canonSkills()).map((s) => s.slug));
    const unknown = body.skills.filter((s) => !canon.has(s.slug)).map((s) => s.slug);
    if (unknown.length) throw new BadRequestException(`Unknown skills: ${[...new Set(unknown)].join(', ')}`);

    const prev = new Map(parsed.skills.map((s) => [s.slug, s]));
    const next = new Map<string, ParsedProfile['skills'][number]>();
    for (const s of body.skills) {
      if (s.level < 1) continue; // level 0 = remove
      next.set(s.slug, { slug: s.slug, level: s.level, evidence: prev.get(s.slug)?.evidence ?? '' });
    }
    const updated: ParsedProfile = {
      ...parsed,
      skills: [...next.values()].sort((a, b) => a.slug.localeCompare(b.slug)),
      currentRole: body.currentRole === undefined ? parsed.currentRole : body.currentRole?.trim() || null,
      yearsExperience: body.yearsExperience ?? parsed.yearsExperience,
    };
    const saved = await this.prisma.profile.update({
      where: { id },
      data: { parsedJson: updated as object, yearsExperience: updated.yearsExperience, currentRole: updated.currentRole },
    });
    return this.view(saved, true);
  }

  /** Quick, LLM-free gap preview for a catalogue role. */
  async gapPreview(userId: string, id: string, roleSlug: string) {
    const row = await this.owned(userId, id);
    const { role, requirements } = await this.goals.requirementsForRole(roleSlug);
    const analysis = await this.gaps.analyse(row.parsedJson as unknown as ParsedProfile, requirements);
    return { role: { slug: role.slug, title: role.title }, ...analysis };
  }

  /** Decrypted text, for the planner only. Never returned over the API. */
  async cvText(userId: string, id: string): Promise<string> {
    return decrypt((await this.owned(userId, id)).cvText, this.key);
  }

  async owned(userId: string, id: string) {
    const row = await this.prisma.profile.findFirst({ where: { id, userId } });
    if (!row) throw new NotFoundException('Profile not found'); // 404, not 403: don't reveal other users' ids
    return row;
  }

  private async limit(userId: string) {
    const key = `rl:profile:${userId}:${new Date().toISOString().slice(0, 10)}`;
    const n = await this.redis.incr(key);
    if (n === 1) await this.redis.expire(key, 26 * 3600);
    if (n > PROFILES_PER_DAY) throw tooMany(`You can upload up to ${PROFILES_PER_DAY} different CVs a day.`);
  }

  private async view(row: { id: string; parsedJson: unknown; createdAt: Date }, reused: boolean): Promise<ProfileView> {
    const p = row.parsedJson as ParsedProfile;
    const names = new Map((await this.goals.listSkills()).map((s) => [s.slug, s.name]));
    return {
      id: row.id,
      name: p.name,
      currentRole: p.currentRole,
      yearsExperience: p.yearsExperience,
      roles: p.roles,
      skills: p.skills.map((s) => ({ slug: s.slug, name: names.get(s.slug) ?? s.slug, level: s.level, evidence: s.evidence })),
      createdAt: row.createdAt,
      reused,
    };
  }
}

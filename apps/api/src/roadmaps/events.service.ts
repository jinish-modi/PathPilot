import { Inject, Injectable } from '@nestjs/common';
import Redis from 'ioredis';
import { REDIS } from '../redis/redis.module';

export interface RoadmapEvent {
  status: 'queued' | 'ready' | 'failed';
  stage?: string;
  error?: string | null;
}

export const channel = (id: string) => `roadmap:${id}:events`;
const stageKey = (id: string) => `roadmap:${id}:stage`;

@Injectable()
export class EventsService {
  constructor(@Inject(REDIS) private readonly redis: Redis) {}

  async publish(roadmapId: string, e: RoadmapEvent) {
    if (e.stage) await this.redis.set(stageKey(roadmapId), e.stage, 'EX', 3600);
    await this.redis.publish(channel(roadmapId), JSON.stringify(e));
  }

  stage(roadmapId: string): Promise<string | null> {
    return this.redis.get(stageKey(roadmapId));
  }

  /** A dedicated connection per subscriber; the caller must call close(). */
  async subscribe(roadmapId: string, onEvent: (e: RoadmapEvent) => void): Promise<{ close: () => void }> {
    const sub = this.redis.duplicate();
    sub.on('message', (_ch, msg) => {
      try {
        onEvent(JSON.parse(msg) as RoadmapEvent);
      } catch {
        /* ignore malformed */
      }
    });
    await sub.subscribe(channel(roadmapId));
    return { close: () => void sub.quit().catch(() => sub.disconnect()) };
  }
}

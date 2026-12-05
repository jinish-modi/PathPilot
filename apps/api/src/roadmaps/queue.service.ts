import { Inject, Injectable, Logger, OnApplicationShutdown, OnModuleInit } from '@nestjs/common';
import { Job, Queue, Worker } from 'bullmq';
import Redis from 'ioredis';
import { AppConfig, CONFIG } from '../config/config';

export interface RoadmapJob {
  roadmapId: string;
  kind: 'generate' | 'replan';
}
export type JobHandler = (job: RoadmapJob) => Promise<void>;
export const QUEUE_NAME = 'roadmaps';

@Injectable()
export class QueueService implements OnModuleInit, OnApplicationShutdown {
  private readonly log = new Logger(QueueService.name);
  private queue!: Queue<RoadmapJob>;
  private worker?: Worker<RoadmapJob>;
  private conns: Redis[] = [];
  private resolveHandler!: (h: JobHandler) => void;
  /** Jobs wait here until the pipeline registers itself, so a job left over from a previous run can't race module start-up. */
  private readonly handler = new Promise<JobHandler>((res) => (this.resolveHandler = res));

  constructor(@Inject(CONFIG) private readonly cfg: AppConfig) {}

  /** Wired by GeneratorService so the queue doesn't import the pipeline (avoids a cycle). */
  setHandler(h: JobHandler) {
    this.resolveHandler(h);
  }

  onModuleInit() {
    // BullMQ needs blocking connections with maxRetriesPerRequest = null
    const conn = () => {
      const c = new Redis(this.cfg.REDIS_URL, { maxRetriesPerRequest: null });
      this.conns.push(c);
      return c;
    };
    this.queue = new Queue<RoadmapJob>(QUEUE_NAME, { connection: conn() });
    if (this.cfg.RUN_WORKER) {
      this.worker = new Worker<RoadmapJob>(
        QUEUE_NAME,
        async (job: Job<RoadmapJob>) => {
          await (await this.handler)(job.data);
        },
        { connection: conn(), concurrency: 2 },
      );
      this.worker.on('failed', (job, err) => this.log.error(`job ${job?.id} failed: ${err.message}`));
    }
  }

  async enqueue(job: RoadmapJob, jobId: string): Promise<string> {
    await this.queue.add(job.kind, job, { jobId, attempts: 1, removeOnComplete: { age: 3600 }, removeOnFail: { age: 24 * 3600 } });
    return jobId;
  }

  async onApplicationShutdown() {
    await this.worker?.close();
    await this.queue?.close();
    this.conns.forEach((c) => c.disconnect());
  }
}

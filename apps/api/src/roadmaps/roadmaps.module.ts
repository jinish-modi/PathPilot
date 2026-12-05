import { Global, Module } from '@nestjs/common';
import { EventsService } from './events.service';
import { GeneratorService } from './generator.service';
import { QueueService } from './queue.service';
import { RoadmapsController } from './roadmaps.controller';
import { RoadmapsService } from './roadmaps.service';

@Global()
@Module({
  controllers: [RoadmapsController],
  providers: [RoadmapsService, GeneratorService, QueueService, EventsService],
  exports: [RoadmapsService, GeneratorService, EventsService, QueueService],
})
export class RoadmapsModule {}

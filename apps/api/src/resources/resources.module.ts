import { Global, Module } from '@nestjs/common';
import { EmbeddingsService } from './embeddings.service';
import { LinkCheckService } from './link-check.service';
import { ResourcesController } from './resources.controller';
import { ResourcesService } from './resources.service';

@Global()
@Module({
  controllers: [ResourcesController],
  providers: [ResourcesService, EmbeddingsService, LinkCheckService],
  exports: [ResourcesService, EmbeddingsService, LinkCheckService],
})
export class ResourcesModule {}

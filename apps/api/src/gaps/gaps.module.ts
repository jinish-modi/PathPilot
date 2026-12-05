import { Global, Module } from '@nestjs/common';
import { GapsService } from './gaps.service';

@Global()
@Module({ providers: [GapsService], exports: [GapsService] })
export class GapsModule {}

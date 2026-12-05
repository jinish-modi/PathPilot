import { Global, Module } from '@nestjs/common';
import { AppConfig, CONFIG } from '../config/config';
import { AnthropicClient } from './anthropic.client';
import { LlmService } from './llm.service';
import { MockLlmClient } from './mock.client';
import { LLM_CLIENT } from './types';

@Global()
@Module({
  providers: [
    {
      provide: LLM_CLIENT,
      inject: [CONFIG],
      useFactory: (c: AppConfig) =>
        c.LLM_MODE === 'anthropic'
          ? new AnthropicClient({ apiKey: c.ANTHROPIC_API_KEY, parseModel: c.LLM_PARSE_MODEL, planModel: c.LLM_PLAN_MODEL })
          : new MockLlmClient(),
    },
    LlmService,
  ],
  exports: [LlmService, LLM_CLIENT],
})
export class LlmModule {}

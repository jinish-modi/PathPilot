import Anthropic from '@anthropic-ai/sdk';
import { LlmClient, LlmOutputError, ToolRequest, ToolResponse } from './types';

export interface AnthropicClientOptions {
  apiKey: string;
  parseModel: string;
  planModel: string;
  /** Test seam: inject a fake SDK. */
  sdk?: Pick<Anthropic, 'messages'>;
}

export class AnthropicClient implements LlmClient {
  private readonly sdk: Pick<Anthropic, 'messages'>;
  constructor(private readonly opts: AnthropicClientOptions) {
    this.sdk = opts.sdk ?? new Anthropic({ apiKey: opts.apiKey, maxRetries: 3, timeout: 120_000 });
  }

  async callTool(req: ToolRequest): Promise<ToolResponse> {
    const model = req.tier === 'parse' ? this.opts.parseModel : this.opts.planModel;
    // System prompt and the canonical list repeat on every request, so they carry cache breakpoints.
    const system: Anthropic.TextBlockParam[] = [{ type: 'text', text: req.system, cache_control: { type: 'ephemeral' } }];
    if (req.cachedContext) system.push({ type: 'text', text: req.cachedContext, cache_control: { type: 'ephemeral' } });

    const res = await this.sdk.messages.create({
      model,
      max_tokens: req.maxTokens,
      system,
      messages: req.messages,
      tools: [{ name: req.tool.name, description: req.tool.description, input_schema: req.tool.schema as Anthropic.Tool.InputSchema }],
      tool_choice: { type: 'tool', name: req.tool.name },
    });

    if (res.stop_reason === 'max_tokens') throw new LlmOutputError('Model output was cut off (max_tokens)');
    const block = res.content.find((b): b is Anthropic.ToolUseBlock => b.type === 'tool_use' && b.name === req.tool.name);
    if (!block) throw new LlmOutputError('Model did not call the required tool');
    const u = res.usage as unknown as Record<string, number | undefined>;
    return {
      data: block.input,
      model,
      usage: {
        inputTokens: u.input_tokens ?? 0,
        outputTokens: u.output_tokens ?? 0,
        cacheReadTokens: u.cache_read_input_tokens ?? 0,
        cacheWriteTokens: u.cache_creation_input_tokens ?? 0,
      },
    };
  }
}

import { ArgumentsHost, Catch, ExceptionFilter, HttpStatus, Logger } from '@nestjs/common';
import { LlmOutputError } from '../llm/types';

/**
 * Model and provider failures are not the user's fault and must not look like a crash.
 * Output we couldn't validate -> 502; provider unreachable / overloaded / rate-limited -> 503.
 */
@Catch()
export class LlmErrorFilter implements ExceptionFilter {
  private readonly log = new Logger('LlmErrors');
  catch(e: unknown, host: ArgumentsHost) {
    const res = host.switchToHttp().getResponse();
    const err = e as { status?: number; getStatus?: () => number; getResponse?: () => unknown; name?: string };
    if (e instanceof LlmOutputError) {
      this.log.error(`${e.message} ${e.details.slice(0, 3).join(' | ')}`);
      return res.status(HttpStatus.BAD_GATEWAY).json({ statusCode: 502, error: 'Bad Gateway', message: "We couldn't read that reliably. Please try again, or paste your CV as text." });
    }
    if (typeof err?.getStatus === 'function') {
      // a normal Nest HttpException: keep its status and body
      const body = err.getResponse?.();
      return res.status(err.getStatus()).json(typeof body === 'string' ? { statusCode: err.getStatus(), message: body } : body);
    }
    // body-parser / multer style client errors (too large, malformed JSON): a 4xx the caller caused, with a fixed message.
    const status = (e as { status?: number; statusCode?: number })?.status ?? (e as { statusCode?: number })?.statusCode;
    if (typeof status === 'number' && status >= 400 && status < 500 && !/APIError|AnthropicError|APIConnectionError/.test(err?.name ?? '')) {
      const messages: Record<number, string> = { 400: 'Malformed request.', 413: 'That request is too large.', 415: 'Unsupported content type.' };
      return res.status(status).json({ statusCode: status, error: HttpStatus[status] ?? 'Bad Request', message: messages[status] ?? 'Invalid request.' });
    }
    if (err?.name?.includes('APIError') || err?.name?.includes('AnthropicError') || err?.name === 'APIConnectionError') {
      this.log.error(`provider error: ${(e as Error).message}`);
      return res.status(HttpStatus.SERVICE_UNAVAILABLE).json({ statusCode: 503, error: 'Service Unavailable', message: 'Our AI provider is busy right now. Please try again in a minute.' });
    }
    this.log.error(e instanceof Error ? e.stack ?? e.message : String(e));
    return res.status(HttpStatus.INTERNAL_SERVER_ERROR).json({ statusCode: 500, error: 'Internal Server Error', message: 'Something went wrong on our side.' });
  }
}

import { SetMetadata } from '@nestjs/common';

export interface ThrottleOptions {
  /** Bucket name; routes sharing a name share a counter. */
  name: string;
  limit: number;
  windowSec: number;
}
export const THROTTLE = 'throttle';
/** Tighter per-route limit, applied per client IP and (once signed in) per user, on top of the global default. */
export const Throttle = (name: string, limit: number, windowSec = 60) => SetMetadata(THROTTLE, { name, limit, windowSec } satisfies ThrottleOptions);
export const SKIP_THROTTLE = 'skipThrottle';
export const SkipThrottle = () => SetMetadata(SKIP_THROTTLE, true);

import type { Config } from './config/env.js';
import type { Clock } from './lib/clock.js';
import type { Logger } from './lib/logger.js';
import type { GoogleVerifier } from './modules/auth/google.js';
import type { TokenService } from './modules/auth/tokens.js';
import type { PushSender } from './modules/push/sender.js';

/** Everything route factories and services need, passed in so tests can swap any piece. */
export interface AppContext {
  config: Config;
  logger: Logger;
  clock: Clock;
  tokens: TokenService;
  google: GoogleVerifier;
  push: PushSender;
}

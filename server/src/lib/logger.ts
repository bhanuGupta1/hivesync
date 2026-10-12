import { pino } from 'pino';

export function createLogger(level: string, pretty = false) {
  return pino({
    level,
    // Never write session cookies, CSRF tokens, Google credentials or push keys to the logs.
    redact: {
      paths: [
        'req.headers.cookie',
        'req.headers["x-csrf-token"]',
        'req.headers.authorization',
        'res.headers["set-cookie"]',
        '*.credential',
        '*.keys',
        'keys',
      ],
      censor: '[redacted]',
    },
    ...(pretty ? { transport: { target: 'pino-pretty', options: { colorize: true } } } : {}),
  });
}

export type Logger = ReturnType<typeof createLogger>;

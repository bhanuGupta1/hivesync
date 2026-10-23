import type { ApiError, ErrorCode } from '@hivesync/shared';

/** The server answered with an error body ({ error: { code, message, details } }). */
export class ApiRequestError extends Error {
  constructor(
    readonly status: number,
    readonly code: ErrorCode,
    message: string,
    readonly details?: unknown,
  ) {
    super(message);
    this.name = 'ApiRequestError';
  }
}

/** The request never reached the server: no signal, server down, or the request was aborted. */
export class NetworkError extends Error {
  constructor(cause?: unknown) {
    super("Can't reach HiveSync right now", { cause });
    this.name = 'NetworkError';
  }
}

export interface RequestOptions {
  body?: unknown;
  /** Sent as Idempotency-Key, so a retried write is applied at most once. */
  idempotencyKey?: string;
  signal?: AbortSignal;
}

type Fetch = typeof fetch;

/**
 * Thin JSON client for /api. It adds the CSRF header to every write and turns error responses
 * into ApiRequestError, so callers can branch on `code` instead of parsing bodies.
 */
export class HttpClient {
  private csrfToken: string | null = null;

  constructor(
    private readonly baseUrl = '/api',
    private readonly fetchImpl: Fetch = (...args) => fetch(...args),
  ) {}

  /** Remembers the CSRF token from the current session; null after sign-out. */
  setCsrfToken(token: string | null) {
    this.csrfToken = token;
  }

  /** GET; the CSRF header is only sent on writes. */
  get<T>(path: string, options?: Omit<RequestOptions, 'body'>) {
    return this.request<T>('GET', path, options);
  }
  /** POST with an optional JSON body. */
  post<T>(path: string, options?: RequestOptions) {
    return this.request<T>('POST', path, options);
  }
  /** PUT with an optional JSON body. */

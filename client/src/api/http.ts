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
  put<T>(path: string, options?: RequestOptions) {
    return this.request<T>('PUT', path, options);
  }
  /** PATCH with an optional JSON body. */
  patch<T>(path: string, options?: RequestOptions) {
    return this.request<T>('PATCH', path, options);
  }
  /** DELETE; parameters go in the path. */
  delete<T>(path: string, options?: RequestOptions) {
    return this.request<T>('DELETE', path, options);
  }

  /** Sends one request and returns the parsed JSON body, or throws ApiRequestError / NetworkError. */
  async request<T>(method: string, path: string, options: RequestOptions = {}): Promise<T> {
    const headers: Record<string, string> = { Accept: 'application/json' };
    if (options.body !== undefined) headers['Content-Type'] = 'application/json';
    if (method !== 'GET' && this.csrfToken) headers['X-CSRF-Token'] = this.csrfToken;
    if (options.idempotencyKey) headers['Idempotency-Key'] = options.idempotencyKey;

    let response: Response;
    try {
      response = await this.fetchImpl(`${this.baseUrl}${path}`, {
        method,
        headers,
        credentials: 'same-origin',
        body: options.body === undefined ? undefined : JSON.stringify(options.body),
        signal: options.signal,
      });
    } catch (err) {
      throw new NetworkError(err);
    }

    if (response.status === 204) return undefined as T;
    const text = await response.text();
    const data: unknown = text ? safeJson(text) : undefined;

    if (!response.ok) {
      const error = (data as ApiError | undefined)?.error;
      throw new ApiRequestError(
        response.status,
        error?.code ?? (response.status >= 500 ? 'internal' : 'bad_request'),
        error?.message ?? `Request failed (${response.status})`,
        error?.details,
      );
    }
    return data as T;
  }
}

function safeJson(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export const http = new HttpClient();

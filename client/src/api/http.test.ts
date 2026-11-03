import { describe, expect, it, vi } from 'vitest';
import { ApiRequestError, HttpClient, NetworkError } from './http';

function jsonResponse(status: number, body?: unknown) {
  return new Response(body === undefined ? null : JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json' },
  });
}

describe('HttpClient', () => {
  it('sends the CSRF token and idempotency key on writes only', async () => {
    const fetchImpl = vi.fn(async () => jsonResponse(200, { ok: true }));
    const client = new HttpClient('/api', fetchImpl);
    client.setCsrfToken('csrf-1');

    await client.get('/placements');
    await client.put('/placements/p1', { body: { hiveCount: 4 }, idempotencyKey: 'key-1' });

    const [, getInit] = fetchImpl.mock.calls[0] as unknown as [string, RequestInit];
    const [putUrl, putInit] = fetchImpl.mock.calls[1] as unknown as [string, RequestInit];
    expect((getInit.headers as Record<string, string>)['X-CSRF-Token']).toBeUndefined();
    expect(putUrl).toBe('/api/placements/p1');
    expect(putInit.headers).toMatchObject({
      'X-CSRF-Token': 'csrf-1',
      'Idempotency-Key': 'key-1',
      'Content-Type': 'application/json',
    });
    expect(putInit.body).toBe(JSON.stringify({ hiveCount: 4 }));
  });

  it('turns an error body into ApiRequestError with its code and details', async () => {
    const client = new HttpClient('/api', async () =>
      jsonResponse(409, {
        error: {
          code: 'version_conflict',
          message: 'Changed elsewhere',
          details: { current: { version: 3 } },
        },
      }),
    );
    const err = await client.patch('/placements/p1', { body: {} }).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ApiRequestError);
    expect(err).toMatchObject({
      status: 409,
      code: 'version_conflict',
      message: 'Changed elsewhere',
      details: { current: { version: 3 } },
    });
  });

  it('reports a failed connection as NetworkError, not a server error', async () => {
    const client = new HttpClient('/api', async () => {
      throw new TypeError('Failed to fetch');
    });
    await expect(client.get('/health')).rejects.toBeInstanceOf(NetworkError);
  });

  it('returns undefined for 204 No Content', async () => {
    const client = new HttpClient('/api', async () => new Response(null, { status: 204 }));
    await expect(client.post('/auth/logout')).resolves.toBeUndefined();
  });

  it('falls back to a generic message when a proxy returns HTML', async () => {
    const client = new HttpClient(
      '/api',
      async () => new Response('<h1>Bad gateway</h1>', { status: 502 }),
    );
    await expect(client.get('/health')).rejects.toMatchObject({ status: 502, code: 'internal' });
  });
});

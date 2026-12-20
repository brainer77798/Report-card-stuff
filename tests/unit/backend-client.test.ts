import { afterEach, describe, expect, it, vi } from 'vitest';

const env = vi.hoisted(() => ({
  backendUrl: 'http://127.0.0.1:8080',
  backendSharedSecret: undefined as string | undefined,
}));

vi.mock('server-only', () => ({}));
vi.mock('@/lib/env', () => ({
  getServerEnv: () => ({
    backendUrl: env.backendUrl,
    backendSharedSecret: env.backendSharedSecret,
  }),
}));

import { callBackend } from '@/lib/backend/client';

const SECRET = 'shared-secret-value-that-is-long-enough-1234';
const BODY = { email: 'ana@example.test' };

afterEach(() => {
  vi.unstubAllGlobals();
  env.backendSharedSecret = undefined;
});

describe('callBackend', () => {
  it('does not call the backend when no shared secret is configured', async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal('fetch', fetchMock);

    const result = await callBackend('/v1/auth/sign-up', BODY);

    expect(result).toEqual({ ok: false, kind: 'server' });
    expect(fetchMock).not.toHaveBeenCalled();
  });

  it('sends the shared secret as a header and returns the body on success', async () => {
    env.backendSharedSecret = SECRET;
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(JSON.stringify({ ok: true }), { status: 202 }));
    vi.stubGlobal('fetch', fetchMock);

    const result = await callBackend('/v1/auth/sign-up', BODY);

    expect(result).toEqual({ ok: true, body: { ok: true } });
    const [url, init] = fetchMock.mock.calls[0] as [string, RequestInit];
    expect(url).toBe('http://127.0.0.1:8080/v1/auth/sign-up');
    expect(init.method).toBe('POST');
    expect((init.headers as Record<string, string>)['X-Backend-Key']).toBe(SECRET);
    expect(init.body).toBe(JSON.stringify(BODY));
  });

  it('passes on the error kind the backend names', async () => {
    env.backendSharedSecret = SECRET;
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ error: 'invalid_code' }), { status: 422 }),
        ),
    );

    expect(await callBackend('/v1/auth/sign-up/verify', { token: '000000' })).toEqual({
      ok: false,
      kind: 'invalid_code',
    });
  });

  it('reports a network failure when the backend does not answer', async () => {
    env.backendSharedSecret = SECRET;
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('fetch failed')));

    expect(await callBackend('/v1/auth/recovery', BODY)).toEqual({ ok: false, kind: 'network' });
  });

  it('treats a non-JSON failure as a server problem', async () => {
    env.backendSharedSecret = SECRET;
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('<html>oops</html>', { status: 502 })),
    );

    expect(await callBackend('/v1/auth/recovery', BODY)).toEqual({ ok: false, kind: 'server' });
  });
});

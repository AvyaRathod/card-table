import { createExecutionContext, env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '../src/errors';
import worker from '../src/index';

afterEach(() => vi.restoreAllMocks());

describe('reportError', () => {
  it('off without a PostHog token', async () => {
    const f = vi.spyOn(globalThis, 'fetch');
    await reportError({ ...env, POSTHOG_PROJECT_TOKEN: undefined }, new Error('boom'), { where: 'test' });
    expect(f).not.toHaveBeenCalled();
  });

  it('sends the error to PostHog, on the visitor named by the browser', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response('{}'));
    await reportError({ ...env, POSTHOG_PROJECT_TOKEN: 'phc_test', POSTHOG_HOST: 'https://ph.example' }, new Error('boom'), { distinctId: 'anon-1', where: 'worker' });
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toMatch(/^https:\/\/ph\.example\//);
    const raw = new Response(init?.body as BodyInit);
    const gzip = new Headers(init?.headers).get('Content-Encoding') === 'gzip';
    const body = await (gzip ? new Response(raw.body!.pipeThrough(new DecompressionStream('gzip'))) : raw).text();
    expect(body).toContain('$exception');
    expect(body).toContain('anon-1');
    expect(body).toContain('boom');
  });
});

describe('analytics through our own address', () => {
  const ask = (path: string, init: RequestInit = {}) =>
    worker.fetch(new Request(`http://room.test${path}`, init), { ...env, POSTHOG_HOST: 'https://us.i.posthog.com' }, createExecutionContext());

  it('passes events on without our cookies or sign-in; scripts come from the assets host; nothing else is reachable', async () => {
    const f = vi.spyOn(globalThis, 'fetch').mockImplementation(async () => new Response('ok'));
    await ask('/ct/e/?v=1', { method: 'POST', body: 'hi', headers: { Cookie: 'c=1', Authorization: 'Bearer t', 'CF-Connecting-IP': '203.0.113.7' } });
    const [url, init] = f.mock.calls[0]!;
    expect(String(url)).toBe('https://us.i.posthog.com/e/?v=1');
    const h = new Headers(init!.headers);
    expect([h.get('Cookie'), h.get('Authorization'), h.get('X-Forwarded-For')]).toEqual([null, null, '203.0.113.7']);
    await ask('/ct/static/array.js');
    expect(String(f.mock.calls[1]![0])).toBe('https://us-assets.i.posthog.com/static/array.js');
    await ask('/ct//evil.example/x');
    expect(new URL(String(f.mock.calls[2]![0])).hostname).toBe('us.i.posthog.com');
  });
});

import { env } from 'cloudflare:test';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { reportError } from '../src/errors';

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

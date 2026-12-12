import { PostHog } from 'posthog-node';
import type { Env } from './index';

/**
 * Sends a server error to PostHog error tracking (off when POSTHOG_PROJECT_TOKEN is unset). Pass the promise to
 * waitUntil: it finishes after the response. distinctId: the browser's PostHog id from its X-POSTHOG-DISTINCT-ID
 * header, so the error shows on that visitor; without one PostHog files it under no person.
 */
export async function reportError(env: Env, err: unknown, opts: { distinctId?: string | null; where: string; [k: string]: unknown }) {
  if (!env.POSTHOG_PROJECT_TOKEN) return;
  const { distinctId, ...properties } = opts;
  try {
    // A client per error: errors are rare, and a Worker can't keep one between requests anyway.
    const ph = new PostHog(env.POSTHOG_PROJECT_TOKEN, { host: env.POSTHOG_HOST, flushAt: 1, flushInterval: 0 });
    await ph.captureExceptionImmediate(err, { distinctId: distinctId ?? undefined, properties: { ...properties, source: 'server' } });
  } catch {} // reporting must never break the request
}

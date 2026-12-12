'use client';
import posthog from 'posthog-js';
import { useEffect } from 'react';

/** A crash in the root layout or first render: report it (an error boundary catches it before PostHog's autocapture). */
export default function GlobalError({ error, reset }: { error: Error & { digest?: string }; reset: () => void }) {
  useEffect(() => {
    posthog.captureException(error);
  }, [error]);
  return (
    <html lang="en">
      <body>
        <main className="home">
          <h1>Something went wrong</h1>
          <p>Sorry about that. It has been reported.</p>
          <button type="button" className="btn primary-btn" onClick={reset}>
            Try again
          </button>{' '}
          <a className="btn" href="/">
            Back to home
          </a>
        </main>
      </body>
    </html>
  );
}

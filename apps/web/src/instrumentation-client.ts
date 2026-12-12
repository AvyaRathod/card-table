import posthog from 'posthog-js';

// Leave missing tokens unset and leave the client uninitialized rather than passing an empty or placeholder key.
const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN?.trim();
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST?.trim() || 'https://us.i.posthog.com';

if (token) {
  posthog.init(token, {
    // This is a static export, so there are no rewrites to proxy through: events go straight to PostHog.
    api_host: host,
    ui_host: host.includes('eu.') ? 'https://eu.posthog.com' : 'https://us.posthog.com', // The PostHog app for your region
    // Include the defaults option as required by PostHog
    defaults: '2026-08-30',
    // Enables capturing unhandled exceptions via Error Tracking
    capture_exceptions: true,
    // Identifies this app in PostHog Logs. Only posthog.logger calls are sent; console output is not captured.
    logs: {
      serviceName: 'card-table-web',
      environment: process.env.NODE_ENV,
    },
    // Turn on debug in development mode
    debug: process.env.NODE_ENV === 'development',
  });
} else if (process.env.NODE_ENV === 'development') {
  console.error(
    'NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN variable required by PostHog is missing or un-configured, this causes events to be silently missed. This error stops appearing once NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN is configured',
  );
}

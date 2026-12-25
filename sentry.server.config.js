import * as Sentry from '@sentry/nextjs';

// Server-side counterpart to instrumentation-client.js — see that
// file's comment for why this exists. Registered via instrumentation.js,
// per Next.js's own instrumentation-hook convention.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
});

import * as Sentry from '@sentry/nextjs';

// Client-side error monitoring — see sentry.server.config.js for the
// server-side counterpart and instrumentation.js for how Next.js wires
// both in. Added Dec 2026, in direct response to a real incident (see
// app/error.js's own comment, and CHANGELOG.md): the installed native
// app wraps the live site in a bare WKWebView with no dev tools, so when
// something crashed on a visitor's device, nobody — not Taylor, not
// Claude — could see what actually threw, only a description of
// symptoms. That bug took many rounds of guessing to track down; this
// is what would have shown the real stack trace immediately instead.
//
// Deliberately conservative for now: no Session Replay, no in-app
// Feedback Widget — both record more about what a real visitor did and
// deserve their own explicit decision rather than riding in silently
// alongside plain error capture.
Sentry.init({
  dsn: process.env.NEXT_PUBLIC_SENTRY_DSN,
  tracesSampleRate: process.env.NODE_ENV === 'development' ? 1.0 : 0.1,
});

export const onRouterTransitionStart = Sentry.captureRouterTransitionStart;

'use client';

// TEMPORARY — added only to generate one real production error and
// confirm it actually reaches Sentry end to end, per Sentry's own
// documented verification method (a real thrown error, not a devtools
// console eval, which Sentry explicitly can't see). Delete this whole
// folder once that's confirmed; it's not meant to stay in the app.
export default function DebugSentryCheck() {
  throw new Error('Sentry verification test error — safe to ignore, this page is removed immediately after confirming capture');
}

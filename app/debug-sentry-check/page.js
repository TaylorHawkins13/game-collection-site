'use client';

// TEMPORARY — added only to generate one real production error and
// confirm it actually reaches Sentry end to end, per Sentry's own
// documented verification method. Deliberately behind a button click,
// not an unconditional throw during render — an unconditional throw
// crashes Next.js's own build-time static prerendering, not just a
// visitor's browser (confirmed the hard way: see this file's git
// history). Delete this whole folder once confirmed; it's not meant to
// stay in the app.
export default function DebugSentryCheck() {
  return (
    <button
      type="button"
      onClick={() => {
        throw new Error('Sentry verification test error — safe to ignore, this page is removed immediately after confirming capture');
      }}
    >
      Break the world
    </button>
  );
}

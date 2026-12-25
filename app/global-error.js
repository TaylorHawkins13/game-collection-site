'use client';

import { useEffect } from 'react';
import * as Sentry from '@sentry/nextjs';

// Next.js's separate convention for an error thrown by the ROOT layout.js
// itself (Navbar/Footer/etc.) — app/error.js just above handles every
// other page/segment, but can't catch a crash in the layout wrapping it,
// since it renders *inside* that layout. This one replaces the entire
// document when it fires, so (per Next.js's own requirement for this
// file) it renders its own <html>/<body> rather than relying on
// layout.js's — meaning it can't assume Navbar/Footer survived, since
// this only exists because they may not have. Still kept deliberately
// plain otherwise (inline styles, no app-component imports) for the same
// reason: whatever broke the root layout could in principle be a shared
// import this file would otherwise pull in too. Sentry's own SDK is the
// one deliberate exception, added Dec 2026 — it's already initialized
// independently in instrumentation-client.js, so importing it here just
// reports the error, it carries none of the app's own state.
export default function GlobalError({ error, reset }) {
  useEffect(() => {
    // Sentry wired up Dec 2026 (see CHANGELOG.md) — a crash severe
    // enough to take out the root layout itself is exactly the kind
    // worth knowing about immediately, not just when a user happens to
    // describe it.
    Sentry.captureException(error);
  }, [error]);

  // Hardcoded to the dark theme's own :root token values (app/globals.css)
  // rather than referencing var(--bg) etc. — this document never goes
  // through layout.js, so there's no guarantee globals.css's cascade (or
  // the light-theme override, which keys off a data-theme attribute set
  // by client JS that may not have run) is actually in effect here.
  return (
    <html lang="en">
      <body
        style={{
          margin: 0,
          minHeight: '100vh',
          display: 'flex',
          alignItems: 'center',
          justifyContent: 'center',
          background: '#0f1220',
          color: '#f4f1ea',
          fontFamily: '-apple-system, BlinkMacSystemFont, "Segoe UI", Roboto, Helvetica, Arial, sans-serif',
          padding: 24,
        }}
      >
        <div style={{ textAlign: 'center', maxWidth: 420 }}>
          <div style={{ fontSize: 44, marginBottom: 10 }}>Something went wrong</div>
          <p style={{ color: '#9aa3b8', margin: '0 0 20px' }}>
            The page hit an error loading. Try again, or reload if that doesn&rsquo;t help.
          </p>
          <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
            <button
              type="button"
              onClick={() => reset()}
              style={{
                background: '#d4af37',
                color: '#0f1220',
                border: 'none',
                borderRadius: 8,
                padding: '10px 18px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Try again
            </button>
            <button
              type="button"
              onClick={() => window.location.reload()}
              style={{
                background: 'transparent',
                color: '#f4f1ea',
                border: '1px solid rgba(255, 255, 255, 0.08)',
                borderRadius: 8,
                padding: '10px 18px',
                fontWeight: 600,
                cursor: 'pointer',
              }}
            >
              Reload page
            </button>
          </div>
        </div>
      </body>
    </html>
  );
}

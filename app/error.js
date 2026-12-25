'use client';

import { useEffect } from 'react';
import { AlertTriangle, RefreshCw } from 'lucide-react';

// Next.js App Router's special error-boundary convention — this file
// catches any render error thrown by a page/segment under app/ (anything
// NOT inside the root layout.js itself, which needs the separate
// app/global-error.js convention instead — Navbar/Footer/MobileBottomNav
// still render around this, so a crash here still leaves real
// navigation on screen, not a truly blank page).
//
// Built in response to a real incident (Dec 2026, see CHANGELOG.md): the
// installed native app (iOS/macOS, wrapping the live site in a bare
// WKWebView with no dev tools and no way to see a thrown error) started
// showing a fully blank, content-less home page on several of Taylor's
// devices, surviving even a full delete-and-reinstall — meaning
// whatever's failing is failing hard enough that nothing ever reaches
// the screen, with zero way for him to recover short of knowing to force
// a hard reload. There was no error boundary anywhere in this app before
// now, on any page — so ANY uncaught render error, from any cause,
// produced exactly that same "nothing on screen, nothing to click"
// state. This doesn't diagnose what's actually throwing (that needs
// real console access — Safari's Web Inspector, paired to the installed
// app, is the real next diagnostic step), but it means a crash like this
// one now has to leave the visitor a way out: a plain "Something went
// wrong" message plus a button, instead of nothing at all.
export default function Error({ error, reset }) {
  useEffect(() => {
    // No error-tracking service wired up anywhere in this app yet (see
    // ROADMAP.md) — logging to the console is the only visibility this
    // gets today. Still useful: it's exactly what Safari's Web Inspector,
    // paired to the installed app, would need to actually see to diagnose
    // the real underlying cause here.
    console.error(error);
  }, [error]);

  return (
    <main className="container">
      <div className="empty-state" style={{ marginTop: 60 }}>
        <span className="empty-state-icon-badge">
          <AlertTriangle aria-hidden="true" />
        </span>
        <div className="big">Something went wrong</div>
        <p className="sub" style={{ margin: '8px 0 20px' }}>
          This page hit an error loading. Try again, or reload the page if that doesn&rsquo;t help.
        </p>
        <div style={{ display: 'flex', gap: 10, justifyContent: 'center', flexWrap: 'wrap' }}>
          <button type="button" className="btn-primary" onClick={() => reset()}>
            <RefreshCw aria-hidden="true" /> Try again
          </button>
          <button type="button" className="btn-ghost" onClick={() => window.location.reload()}>
            Reload page
          </button>
        </div>
      </div>
    </main>
  );
}

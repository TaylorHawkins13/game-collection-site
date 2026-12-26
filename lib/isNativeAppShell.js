// Detects Shelf Life's installed native App Store app (iOS/iPadOS/macOS,
// built via PWABuilder -- see WebView.swift) so Pro purchase UI can be
// hidden there.
//
// Why: Apple's App Store rules require purchases that unlock something
// inside a native app to go through Apple's own In-App Purchase system,
// not a third party like Stripe. Building real StoreKit support would be a
// substantial separate project (server-side receipt validation, App Store
// Connect product setup, Apple's own cut of each sale). The simplest fully
// -compliant alternative is to not expose any purchase mechanism at all
// inside the native app -- Apple has no requirement that a feature be
// purchasable in-app, only that IF it is, Apple's own payment system is
// used. Pro purchase stays available everywhere else: a regular desktop or
// mobile browser, AND a "Add to Home Screen" / "Add to Dock" web-app
// install, since neither of those is distributed through the App Store and
// so isn't governed by these rules at all.
//
// WebView.swift's customUserAgent ends in " PWAShell", a marker string
// chosen specifically so it can be detected here -- no other context
// (regular browser, or a Safari/Chrome "add to home screen" PWA install)
// produces it.
export function isNativeAppShell() {
  if (typeof navigator === 'undefined') return false;
  return navigator.userAgent.includes('PWAShell');
}

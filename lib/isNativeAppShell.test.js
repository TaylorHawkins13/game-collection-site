// @vitest-environment jsdom
//
// Needs a real `navigator` global to safely stub `userAgent` on, rather
// than the default 'node' environment every other *.test.js file in lib/
// runs under (see vitest.config.mjs's comment on the node/jsdom split) —
// this is the one plain lib/ module that genuinely needs it.
import { afterEach, describe, it, expect, vi } from 'vitest';
import { isNativeAppShell } from './isNativeAppShell.js';

describe('isNativeAppShell', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('is true for the native app wrapper\'s exact user agent string (see WebView.swift)', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1 PWAShell',
    });
    expect(isNativeAppShell()).toBe(true);
  });

  it('is false for a regular mobile Safari user agent (no PWAShell marker)', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    });
    expect(isNativeAppShell()).toBe(false);
  });

  it('is false for a desktop browser user agent', () => {
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Safari/605.1.15',
    });
    expect(isNativeAppShell()).toBe(false);
  });

  it('is false for an "Add to Home Screen"/"Add to Dock" PWA install, which keeps the browser\'s own user agent', () => {
    // Confirms this only catches the App Store native wrapper specifically
    // — a standalone web-app install is NOT governed by Apple's App Store
    // rules and must keep seeing the Pro purchase option.
    vi.stubGlobal('navigator', {
      userAgent:
        'Mozilla/5.0 (iPhone; CPU iPhone OS 18_2 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.2 Mobile/15E148 Safari/604.1',
    });
    expect(isNativeAppShell()).toBe(false);
  });

  it('does not throw when navigator is undefined (e.g. during server-side rendering)', () => {
    vi.stubGlobal('navigator', undefined);
    expect(isNativeAppShell()).toBe(false);
  });
});

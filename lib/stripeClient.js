// Lazy Stripe client, following the same { error: 'not_configured' }
// degrade-gracefully pattern already used across this codebase for every
// other optional external integration (IGDB, Sentry, Discogs, CRON_SECRET
// — see lib/igdbSearch.js, app/api/cron/refresh-currency-rates/route.js).
// Taylor hasn't finished signing up for Stripe yet (ROADMAP item 30,
// Dec 2026) — this is written so the whole Pro tier is ready to go live
// the moment real keys exist in Vercel's env vars, with no further code
// changes needed.
//
// Requires the `stripe` npm package (added to package.json alongside
// this file).
import Stripe from 'stripe';

let cachedClient = null;

// Returns a configured Stripe client + the one-time Pro price's ID, or
// null if STRIPE_SECRET_KEY / STRIPE_PRICE_ID aren't set yet. Never
// throws — every caller should treat null the same way the rest of the
// app treats { error: 'not_configured' }.
export function getStripeClient() {
  const secretKey = process.env.STRIPE_SECRET_KEY;
  const priceId = process.env.STRIPE_PRICE_ID;
  if (!secretKey || !priceId) return null;

  if (!cachedClient) {
    cachedClient = new Stripe(secretKey);
  }
  return { stripe: cachedClient, priceId };
}

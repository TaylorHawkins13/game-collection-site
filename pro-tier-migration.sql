-- Adds the one column the Pro tier needs (ROADMAP item 30, Dec 2026): a
-- one-time lifetime purchase, not a subscription, so a single nullable
-- timestamp is enough -- null means not Pro, any real value means Pro,
-- forever, no expiry/renewal logic needed. Set exactly once, only by
-- app/api/stripe/webhook's checkout.session.completed handler, once
-- Stripe is actually wired up with real keys.
alter table profiles add column if not exists pro_purchased_at timestamptz;

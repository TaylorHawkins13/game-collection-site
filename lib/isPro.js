// Whether an account has purchased the Pro tier (ROADMAP item 30, Dec
// 2026) — a one-time lifetime unlock, not a subscription, so this is
// just "has profiles.pro_purchased_at ever been set", not a cadence or
// expiry check. Centralized here (rather than ad hoc `Boolean(profile?.
// pro_purchased_at)` checks scattered across the app) so every gated
// feature agrees on exactly one definition of "is Pro" and so the day
// this project ever needs a real subscription instead, there's one
// function to change instead of a site-wide find/replace.
export function isProUser(profile) {
  return Boolean(profile?.pro_purchased_at);
}

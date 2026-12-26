import { NextResponse } from 'next/server';
import { createClient } from '@/lib/supabaseServer';
import { getStripeClient } from '@/lib/stripeClient';
import { SITE_URL } from '@/lib/siteUrl';

// Starts a Stripe Checkout session for the Pro tier's one-time purchase
// (ROADMAP item 30, Dec 2026 — a single lifetime unlock, not a recurring
// subscription). The signed-in user's id goes in as client_reference_id
// so the webhook (app/api/stripe/webhook/route.js) knows whose
// profiles row to mark once payment actually completes — nothing here
// grants Pro directly; this route only ever starts a checkout, it never
// writes pro_purchased_at itself.
export async function POST() {
  const supabase = await createClient();
  const {
    data: { user: viewer },
  } = await supabase.auth.getUser();
  if (!viewer) {
    return NextResponse.json({ error: 'You need to be signed in to do that.' }, { status: 401 });
  }

  const client = getStripeClient();
  if (!client) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }

  try {
    const session = await client.stripe.checkout.sessions.create({
      mode: 'payment',
      line_items: [{ price: client.priceId, quantity: 1 }],
      client_reference_id: viewer.id,
      customer_email: viewer.email,
      success_url: `${SITE_URL}/dashboard?settingsTab=pro&upgraded=1`,
      cancel_url: `${SITE_URL}/dashboard?settingsTab=pro`,
    });

    if (!session.url) {
      throw new Error('Stripe did not return a checkout URL');
    }
    return NextResponse.json({ url: session.url });
  } catch (err) {
    console.error('Failed to create Stripe checkout session', err);
    return NextResponse.json(
      { error: "Couldn't start checkout — try again, or contact support if it keeps failing." },
      { status: 500 }
    );
  }
}

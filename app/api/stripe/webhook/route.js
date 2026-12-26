import { NextResponse } from 'next/server';
import { createAdminClient } from '@/lib/supabaseAdmin';
import { getStripeClient } from '@/lib/stripeClient';

export const dynamic = 'force-dynamic';

// Stripe calls this the moment a Pro checkout actually completes — this
// is the ONLY place profiles.pro_purchased_at ever gets set (ROADMAP
// item 30, Dec 2026). Deliberately not done in the checkout route or in
// the browser after redirect: either of those would let someone grant
// themselves Pro for free just by hitting the success URL directly
// without ever paying, since neither can be trusted the way a signed
// webhook event from Stripe itself can.
//
// Needs STRIPE_WEBHOOK_SECRET set (from the webhook endpoint Taylor
// creates in the Stripe dashboard once the account exists) in addition
// to STRIPE_SECRET_KEY/STRIPE_PRICE_ID — signature verification is what
// stops anyone else from POSTing a fake "payment completed" event here.
export async function POST(request) {
  const client = getStripeClient();
  const webhookSecret = process.env.STRIPE_WEBHOOK_SECRET;
  if (!client || !webhookSecret) {
    return NextResponse.json({ error: 'not_configured' }, { status: 503 });
  }

  const signature = request.headers.get('stripe-signature');
  const rawBody = await request.text();

  let event;
  try {
    event = client.stripe.webhooks.constructEvent(rawBody, signature, webhookSecret);
  } catch (err) {
    console.error('Stripe webhook signature verification failed', err);
    return NextResponse.json({ error: 'Invalid signature' }, { status: 400 });
  }

  if (event.type === 'checkout.session.completed') {
    const session = event.data.object;
    const userId = session.client_reference_id;
    if (userId) {
      const admin = createAdminClient();
      const { error } = await admin
        .from('profiles')
        .update({ pro_purchased_at: new Date().toISOString() })
        .eq('id', userId);
      if (error) {
        console.error('Failed to mark profile as Pro after checkout', error);
        // Still 200 — Stripe otherwise retries the webhook for hours, and
        // this specific failure (a DB write erroring) won't fix itself
        // on retry. Logged above for manual follow-up instead.
      }
    } else {
      console.error('Stripe checkout.session.completed arrived with no client_reference_id', session.id);
    }
  }

  return NextResponse.json({ received: true });
}

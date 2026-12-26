import { redirect } from 'next/navigation';
import { createClient } from '@/lib/supabaseServer';
import InsightsClient from './InsightsClient';
import { isProUser } from '@/lib/isPro';

export const metadata = {
  title: 'Collection Insights',
};

export default async function InsightsPage() {
  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();

  if (!user) {
    redirect('/login');
  }

  const { data: profile } = await supabase
    .from('profiles')
    .select('currency, pro_purchased_at')
    .eq('id', user.id)
    .single();

  const [{ data: games }, { data: rateRows }] = await Promise.all([
    supabase
      .from('games')
      .select(
        'item_type, platforms, genre, price, price_currency, market_price, market_price_currency, copy_type, ownership, purchase_date, created_at, play_status, trophy_completion, grade, card_set, series, publisher, player_name, format'
      )
      .eq('user_id', user.id),
    // For currency conversion in InsightsClient's dollar-denominated
    // panels (see ROADMAP.md "Live currency conversion",
    // lib/valueSnapshot.js) — same table the leaderboard and the
    // dashboard/profile "Collection value" stats already read.
    supabase.from('currency_rates_to_usd').select('code, rate_to_usd'),
  ]);

  const rates = Object.fromEntries((rateRows || []).map((r) => [r.code, r.rate_to_usd]));

  return (
    <InsightsClient
      games={games || []}
      currency={profile?.currency || 'USD'}
      rates={rates}
      isPro={isProUser(profile)}
    />
  );
}

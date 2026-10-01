import { NextResponse } from 'next/server';
import { searchManga } from '@/lib/mangaLookup';

// Thin client-facing wrapper GameModal's "Search" button calls for Manga —
// the real AniList query logic lives in lib/mangaLookup.js, same split as
// /api/lego-search + lib/legoLookup.js. No API key needed (see that file's
// own module comment), so unlike /api/lego-search or /api/comic-search
// there's no `not_configured` branch to handle here.
export const maxDuration = 20;

export async function GET(request) {
  const { searchParams } = new URL(request.url);
  const q = searchParams.get('q') || '';
  const result = await searchManga(q);
  if (result.error) {
    return NextResponse.json({ error: result.error }, { status: 502 });
  }
  return NextResponse.json({ results: result.results });
}

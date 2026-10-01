// Manga auto-fill via AniList's public GraphQL API (graphql.anilist.co) —
// free, no key or signup required, unlike Rebrickable/Comic Vine. Checked
// directly before building (Sept 2026, ROADMAP.md item 28, requested
// directly): both Jikan (the well-established unofficial MyAnimeList REST
// API) and AniList's own official GraphQL API expose manga
// title/cover/author/volume-count data. Jikan was hitting a real, live
// upstream outage while this was being built — a direct hit on
// api.jikan.moe returned an actual 504 ("Jikan failed to connect to
// MyAnimeList") — so AniList is the one this actually shipped against and
// verified live (a real POST to graphql.anilist.co from a browser,
// confirming the response shape below and a 30-requests/minute rate
// limit, no key needed).
//
// Architectural note worth being upfront about: AniList (like Jikan)
// models manga at the whole-series level only — there's no per-volume
// cover art or per-volume object at all, unlike Comic Vine (per-issue),
// Rebrickable (per-set), or TCGdex/Scryfall (per-card). That rules out a
// real "master set" browse-by-volume the way LEGO/comics/cards get (see
// lib/seriesLookup.js's isMasterSetType, which deliberately leaves manga
// off that list — same as Funko Pops) — but it's a clean fit for what
// this was actually asked to build: a typeahead that fills in
// Series/Author/cover from a single search, the same shape
// lib/openLibraryAuthorLookup.js already gives Books. Volume # stays a
// manually-entered per-copy field — that's what varies between rows of
// the same series, not something a series-level search could know, the
// same reasoning issue_number/card_number already work this way for
// Comic Vine-backed comics/cards.
const TIMEOUT_MS = 8000;
const ANILIST_URL = 'https://graphql.anilist.co';

async function fetchWithTimeout(url, options) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

const SEARCH_QUERY = `
query ($search: String) {
  Page(page: 1, perPage: 8) {
    media(search: $search, type: MANGA, sort: SEARCH_MATCH) {
      id
      title { romaji english native }
      coverImage { large medium }
      startDate { year }
      status
      volumes
      chapters
      siteUrl
      staff(sort: RELEVANCE, perPage: 4) {
        edges { role node { name { full } } }
      }
    }
  }
}`;

// AniList's own staff role strings for a manga's creator(s) are "Story &
// Art" (one mangaka doing both — the overwhelming majority of search
// results), or a split "Story"/"Art" credit for series where they're
// different people. Prefers "Story & Art" when present; falls back to
// "Story" (the writer, arguably the more recognizable name for a split
// team — e.g. a light-novel-to-manga adaptation), then to whichever
// staff credit is simply listed first rather than showing nothing.
function authorFrom(staffEdges) {
  if (!Array.isArray(staffEdges)) return '';
  const storyAndArt = staffEdges.find((e) => e.role === 'Story & Art');
  if (storyAndArt?.node?.name?.full) return storyAndArt.node.name.full;
  const story = staffEdges.find((e) => e.role === 'Story');
  if (story?.node?.name?.full) return story.node.name.full;
  const first = staffEdges.find((e) => e.node?.name?.full);
  return first?.node?.name?.full || '';
}

function statusLabel(status) {
  switch (status) {
    case 'RELEASING':
      return 'Ongoing';
    case 'FINISHED':
      return 'Finished';
    case 'NOT_YET_RELEASED':
      return 'Not yet released';
    case 'CANCELLED':
      return 'Cancelled';
    case 'HIATUS':
      return 'On hiatus';
    default:
      return '';
  }
}

export async function searchManga(query) {
  const q = (query || '').trim();
  if (!q) return { results: [] };

  try {
    const res = await fetchWithTimeout(ANILIST_URL, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Accept: 'application/json' },
      body: JSON.stringify({ query: SEARCH_QUERY, variables: { search: q } }),
    });
    if (!res.ok) return { error: 'search_failed' };
    const data = await res.json();
    const media = data?.data?.Page?.media || [];
    const results = media.map((m) => {
      const name = m.title?.english || m.title?.romaji || m.title?.native || 'Untitled';
      const creator = authorFrom(m.staff?.edges);
      const label = statusLabel(m.status);
      const volLabel = m.volumes ? `${m.volumes} vol.` : label;
      return {
        kind: 'manga',
        id: m.id,
        name,
        creator,
        cover: m.coverImage?.large || m.coverImage?.medium || '',
        year: m.startDate?.year || null,
        subtitle: [creator, volLabel, m.startDate?.year ? String(m.startDate.year) : ''].filter(Boolean).join(' · '),
      };
    });
    return { results };
  } catch {
    return { error: 'search_failed' };
  }
}

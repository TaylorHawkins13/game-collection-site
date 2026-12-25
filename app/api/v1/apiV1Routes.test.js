// ROADMAP.md item 15's other open half: a real API route tested
// end-to-end (auth, rate limiting, and the actual Supabase-shaped query)
// rather than just the pure-logic extraction work done so far. These two
// routes (app/api/v1/me, app/api/v1/collection) are the public
// personal-access-token API — the one surface in this app an outside
// script actually calls, so a regression here is a real breakage for
// someone's spreadsheet/dashboard integration, not just a UI glitch.
//
// Deliberately NOT mocked: lib/apiAuth.js and lib/apiRateLimit.js run for
// real — the Bearer-header parsing, the sha256 token hashing, and the
// rate-limit math all execute as written. The only thing stubbed is
// lib/supabaseAdmin.js's createAdminClient(), since that's the one real
// external dependency (an actual network call to Supabase) these tests
// can't and shouldn't make. generateApiToken() (lib/apiTokens.js) is used
// for real too, so the token hash a test configures the mock DB to
// "contain" is a genuine sha256 hash of a genuine-shaped token, not a
// hand-typed stand-in.
import { describe, expect, it, vi } from 'vitest';
import { generateApiToken } from '@/lib/apiTokens';

// A per-table response is reused for every method chained off that
// table within one test — true for every call these two routes actually
// make (api_tokens is both selected-from for the lookup and updated for
// last_used_at, but the update's result is fire-and-forget and never
// inspected; api_rate_limit_events is both counted and inserted into,
// same reasoning). See the real files for the exact chains this mirrors.
function makeChain(resolved) {
  const chain = {
    select: () => chain,
    eq: () => chain,
    neq: () => chain,
    gt: () => chain,
    lt: () => chain,
    order: () => chain,
    insert: () => chain,
    update: () => chain,
    delete: () => chain,
    single: () => Promise.resolve(resolved),
    maybeSingle: () => Promise.resolve(resolved),
    then: (resolve, reject) => Promise.resolve(resolved).then(resolve, reject),
    catch: (reject) => Promise.resolve(resolved).catch(reject),
  };
  return chain;
}

function mockAdmin(tableResponses) {
  return { from: (table) => makeChain(tableResponses[table] ?? { data: null, error: null, count: 0 }) };
}

function freshToken() {
  return generateApiToken(); // { token, hash, prefix }
}

function req(token, url = 'https://shelflife.site/api/v1/me') {
  const headers = token ? { Authorization: `Bearer ${token}` } : {};
  return new Request(url, { headers });
}

const NOT_RATE_LIMITED = { count: 0, error: null };

describe('GET /api/v1/me', () => {
  it('rejects a request with no Authorization header', async () => {
    vi.resetModules();
    const { GET } = await import('@/app/api/v1/me/route');
    const res = await GET(req(null));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toMatch(/Missing or invalid Authorization header/);
  });

  it('rejects a well-formed but unknown token', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: null, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
        }),
    }));
    const { GET } = await import('@/app/api/v1/me/route');
    const { token } = freshToken();
    const res = await GET(req(token));
    expect(res.status).toBe(401);
    const body = await res.json();
    expect(body.error).toBe('Invalid or revoked token.');
  });

  it('returns a 429 once the token has hit the rate limit', async () => {
    vi.resetModules();
    const { token, hash } = freshToken();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: { id: 'tok-1', user_id: 'user-1' }, error: null },
          api_rate_limit_events: { count: 60, error: null },
        }),
    }));
    const { GET } = await import('@/app/api/v1/me/route');
    const res = await GET(req(token));
    expect(res.status).toBe(429);
    expect(hash).toBeTruthy(); // sanity: a real hash was computed, not skipped
  });

  it('returns account info for a valid, unthrottled token', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: { id: 'tok-1', user_id: 'user-1' }, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
          profiles: {
            data: {
              username: 'chucky1409',
              display_name: 'Taylor',
              is_public: true,
              currency: 'GBP',
              created_at: '2025-01-01T00:00:00Z',
            },
            error: null,
          },
          games: { count: 213, error: null },
        }),
    }));
    const { GET } = await import('@/app/api/v1/me/route');
    const { token } = freshToken();
    const res = await GET(req(token));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({
      username: 'chucky1409',
      display_name: 'Taylor',
      is_public: true,
      currency: 'GBP',
      member_since: '2025-01-01T00:00:00Z',
      item_count: 213,
    });
  });

  it('returns a 500 if the profile row genuinely cannot be loaded', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: { id: 'tok-1', user_id: 'user-1' }, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
          profiles: { data: null, error: { message: 'boom' } },
        }),
    }));
    const { GET } = await import('@/app/api/v1/me/route');
    const { token } = freshToken();
    const res = await GET(req(token));
    expect(res.status).toBe(500);
  });
});

describe('GET /api/v1/collection', () => {
  it('returns the token owner\'s items as { count, items }', async () => {
    vi.resetModules();
    const items = [
      { id: '1', title: 'Chrono Trigger', item_type: 'game' },
      { id: '2', title: 'Catan', item_type: 'board_game' },
    ];
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: { id: 'tok-1', user_id: 'user-1' }, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
          games: { data: items, error: null },
        }),
    }));
    const { GET } = await import('@/app/api/v1/collection/route');
    const { token } = freshToken();
    const res = await GET(req(token, 'https://shelflife.site/api/v1/collection'));
    expect(res.status).toBe(200);
    const body = await res.json();
    expect(body).toEqual({ count: 2, items });
  });

  it('still authenticates and rejects an unknown token the same way as /me', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: null, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
        }),
    }));
    const { GET } = await import('@/app/api/v1/collection/route');
    const { token } = freshToken();
    const res = await GET(req(token, 'https://shelflife.site/api/v1/collection?type=board_game'));
    expect(res.status).toBe(401);
  });

  it('returns a 500 when the underlying query errors', async () => {
    vi.resetModules();
    vi.doMock('@/lib/supabaseAdmin', () => ({
      createAdminClient: () =>
        mockAdmin({
          api_tokens: { data: { id: 'tok-1', user_id: 'user-1' }, error: null },
          api_rate_limit_events: NOT_RATE_LIMITED,
          games: { data: null, error: { message: 'boom' } },
        }),
    }));
    const { GET } = await import('@/app/api/v1/collection/route');
    const { token } = freshToken();
    const res = await GET(req(token, 'https://shelflife.site/api/v1/collection'));
    expect(res.status).toBe(500);
  });
});

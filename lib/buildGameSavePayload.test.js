import { describe, it, expect } from 'vitest';
import { buildGameSavePayload } from './buildGameSavePayload.js';

// Minimal valid base form — every field buildGameSavePayload reads,
// defaulted to a harmless value, so each test only has to override what
// it's actually checking.
function baseForm(overrides = {}) {
  return {
    item_type: 'game',
    title: 'Test Item',
    price: '',
    price_currency: null,
    purchase_date: '',
    release_year: '',
    platforms: [],
    play_status: 'backlog',
    condition: '',
    series: '',
    issue_number: '',
    publisher: '',
    writer: '',
    artist: '',
    grade: '',
    is_variant: false,
    variant_notes: '',
    built: false,
    format: '',
    edition: '',
    card_set: '',
    card_number: '',
    player_name: '',
    player_count: '',
    play_time: '',
    region: '',
    completeness: '',
    copy_type: 'physical',
    market_price: null,
    market_price_checked_at: null,
    market_price_currency: null,
    trophy_platinum: false,
    trophy_completion: '',
    ownership: 'owned',
    price_alert_threshold: '',
    price_alert_threshold_currency: null,
    wishlist_priority: '',
    for_sale: false,
    asking_price: '',
    asking_price_currency: null,
    ...overrides,
  };
}

describe('buildGameSavePayload', () => {
  it('trims the title and parses price as a float', () => {
    const result = buildGameSavePayload(baseForm({ title: '  Spaced Title  ', price: '12.5' }), 'USD');
    expect(result.title).toBe('Spaced Title');
    expect(result.price).toBe(12.5);
  });

  it('nulls price and price_currency together when price is blank', () => {
    const result = buildGameSavePayload(baseForm({ price: '', price_currency: 'GBP' }), 'USD');
    expect(result.price).toBeNull();
    expect(result.price_currency).toBeNull();
  });

  it('falls back to the viewer currency when a priced field has no currency tag of its own', () => {
    const result = buildGameSavePayload(baseForm({ price: '10', price_currency: null }), 'GBP');
    expect(result.price_currency).toBe('GBP');
  });

  // Regression test for a real, previously-shipped bug: the dashboard's
  // bulk "Set platform" action offered itself for consoles even though
  // this exact save path silently wipes `platforms` back to empty for
  // any non-game type (CHANGELOG.md, Sept 2026).
  describe('platforms is cleared for every non-game type', () => {
    it('keeps platforms for a game', () => {
      const result = buildGameSavePayload(baseForm({ item_type: 'game', platforms: ['PS5', 'PC'] }), 'USD');
      expect(result.platforms).toEqual(['PS5', 'PC']);
    });

    it('clears platforms for a console, even though a console also has its own notion of hardware', () => {
      const result = buildGameSavePayload(baseForm({ item_type: 'console', platforms: ['PS5'] }), 'USD');
      expect(result.platforms).toEqual([]);
    });

    it('clears platforms for every other type too', () => {
      for (const item_type of [
        'comic',
        'trading_card',
        'vinyl',
        'book',
        'dvd',
        'vhs',
        'cd',
        'funko_pop',
        'lego',
        'manga',
        'board_game',
        'action_figure',
      ]) {
        const result = buildGameSavePayload(baseForm({ item_type, platforms: ['PS5'] }), 'USD');
        expect(result.platforms, `platforms should be cleared for ${item_type}`).toEqual([]);
      }
    });
  });

  // Regression test for a real, previously-shipped bug: the dashboard's
  // bulk "Set ownership" action only wrote the `ownership` column,
  // leaving for_sale/asking_price/wishlist_priority/price_alert_threshold
  // stale after a bulk ownership change, where this exact save path
  // already clears them on a single-item save (CHANGELOG.md, Sept 2026).
  describe('ownership-dependent fields are cleared when ownership moves away from where they apply', () => {
    it('clears for_sale/asking_price when ownership moves away from owned', () => {
      const result = buildGameSavePayload(
        baseForm({ ownership: 'wishlist', for_sale: true, asking_price: '50', asking_price_currency: 'GBP' }),
        'USD'
      );
      expect(result.for_sale).toBe(false);
      expect(result.asking_price).toBeNull();
      expect(result.asking_price_currency).toBeNull();
    });

    it('keeps asking_price when owned, for_sale is on, and a price was entered', () => {
      const result = buildGameSavePayload(
        baseForm({ ownership: 'owned', for_sale: true, asking_price: '50', asking_price_currency: null }),
        'GBP'
      );
      expect(result.for_sale).toBe(true);
      expect(result.asking_price).toBe(50);
      expect(result.asking_price_currency).toBe('GBP');
    });

    it('clears asking_price when owned but the for_sale checkbox itself is off', () => {
      const result = buildGameSavePayload(baseForm({ ownership: 'owned', for_sale: false, asking_price: '50' }), 'USD');
      expect(result.asking_price).toBeNull();
    });

    it('clears price_alert_threshold and wishlist_priority when ownership moves away from wishlist', () => {
      const result = buildGameSavePayload(
        baseForm({
          ownership: 'owned',
          price_alert_threshold: '25',
          price_alert_threshold_currency: 'GBP',
          wishlist_priority: '1',
        }),
        'USD'
      );
      expect(result.price_alert_threshold).toBeNull();
      expect(result.price_alert_threshold_currency).toBeNull();
      expect(result.wishlist_priority).toBeNull();
    });

    it('keeps price_alert_threshold and wishlist_priority for an actual wishlist item', () => {
      const result = buildGameSavePayload(
        baseForm({ ownership: 'wishlist', price_alert_threshold: '25', price_alert_threshold_currency: null, wishlist_priority: '2' }),
        'GBP'
      );
      expect(result.price_alert_threshold).toBe(25);
      expect(result.price_alert_threshold_currency).toBe('GBP');
      expect(result.wishlist_priority).toBe(2);
    });
  });

  describe('copy_type is force-locked to physical for types that are always a physical object', () => {
    it.each(['console', 'funko_pop', 'vhs', 'lego', 'board_game', 'action_figure'])('locks %s to physical regardless of the form value', (item_type) => {
      const result = buildGameSavePayload(baseForm({ item_type, copy_type: 'digital' }), 'USD');
      expect(result.copy_type).toBe('physical');
    });

    it('leaves copy_type alone for a type that can genuinely be digital', () => {
      const result = buildGameSavePayload(baseForm({ item_type: 'book', copy_type: 'digital' }), 'USD');
      expect(result.copy_type).toBe('digital');
    });
  });

  describe('market_price fields are nulled out when a genuinely-digital copy has no resale market', () => {
    it('nulls a stale market_price when switching a book to digital', () => {
      const result = buildGameSavePayload(
        baseForm({ item_type: 'book', copy_type: 'digital', market_price: '15', market_price_currency: 'USD' }),
        'USD'
      );
      expect(result.market_price).toBeNull();
      expect(result.market_price_currency).toBeNull();
    });

    it('keeps market_price for a console even if copy_type somehow says digital', () => {
      // market_price is stored as a number (set directly from the price-
      // check API's response, not typed by hand) -- unlike price/
      // asking_price/price_alert_threshold above, this field is never
      // parsed from a string here.
      const result = buildGameSavePayload(
        baseForm({ item_type: 'console', copy_type: 'digital', market_price: 200, market_price_currency: 'USD' }),
        'USD'
      );
      expect(result.market_price).toBe(200);
    });
  });

  describe('fields are only kept for the item types they actually apply to', () => {
    it('keeps publisher for a manga but clears it for a game', () => {
      expect(buildGameSavePayload(baseForm({ item_type: 'manga', publisher: 'Shueisha' }), 'USD').publisher).toBe('Shueisha');
      expect(buildGameSavePayload(baseForm({ item_type: 'game', publisher: 'Shueisha' }), 'USD').publisher).toBe('');
    });

    it('keeps grade for trading cards but clears it for a book', () => {
      expect(buildGameSavePayload(baseForm({ item_type: 'trading_card', grade: 'PSA 10' }), 'USD').grade).toBe('PSA 10');
      expect(buildGameSavePayload(baseForm({ item_type: 'book', grade: 'PSA 10' }), 'USD').grade).toBe('');
    });

    it('keeps built only for lego, and only as a boolean', () => {
      expect(buildGameSavePayload(baseForm({ item_type: 'lego', built: true }), 'USD').built).toBe(true);
      expect(buildGameSavePayload(baseForm({ item_type: 'game', built: true }), 'USD').built).toBe(false);
    });

    it('keeps writer (Designer) and edition for a board game but clears card_set/card_number (not a trading-card-style type)', () => {
      const result = buildGameSavePayload(
        baseForm({ item_type: 'board_game', writer: 'Klaus Teuber', edition: '5th Edition', card_set: 'should be cleared', card_number: '1' }),
        'USD'
      );
      expect(result.writer).toBe('Klaus Teuber');
      expect(result.edition).toBe('5th Edition');
      expect(result.card_set).toBe('');
      expect(result.card_number).toBe('');
    });

    // Action figures reuse the same four fields Funko Pops already use
    // (card_set/card_number/player_name/publisher), plus grade/is_variant/
    // variant_notes shared with cards/Funko/LEGO, plus format (reused as
    // "Scale" — no separate column exists for it, same reuse pattern
    // board games' format-as-"edition-type-distinction" already set).
    it('keeps card_set/card_number/player_name/publisher/format/grade/is_variant for an action figure', () => {
      const result = buildGameSavePayload(
        baseForm({
          item_type: 'action_figure',
          card_set: 'Marvel Legends',
          card_number: 'F5476',
          player_name: 'Boba Fett',
          publisher: 'Hasbro',
          format: '6-inch',
          grade: 'AFA 85',
          is_variant: true,
          variant_notes: 'SDCC exclusive',
        }),
        'USD'
      );
      expect(result.card_set).toBe('Marvel Legends');
      expect(result.card_number).toBe('F5476');
      expect(result.player_name).toBe('Boba Fett');
      expect(result.publisher).toBe('Hasbro');
      expect(result.format).toBe('6-inch');
      expect(result.grade).toBe('AFA 85');
      expect(result.is_variant).toBe(true);
      expect(result.variant_notes).toBe('SDCC exclusive');
    });

    it('clears writer/edition/player_count/play_time for an action figure (board-game/media-only fields)', () => {
      const result = buildGameSavePayload(
        baseForm({ item_type: 'action_figure', writer: 'should be cleared', edition: 'should be cleared', player_count: '1', play_time: '5 min' }),
        'USD'
      );
      expect(result.writer).toBe('');
      expect(result.edition).toBe('');
      expect(result.player_count).toBe('');
      expect(result.play_time).toBe('');
    });
  });

  describe('player_count/play_time are board-game-only, same as every other narrowly-scoped field', () => {
    it('keeps player_count/play_time for a board game', () => {
      const result = buildGameSavePayload(baseForm({ item_type: 'board_game', player_count: '3-4', play_time: '60-90 min' }), 'USD');
      expect(result.player_count).toBe('3-4');
      expect(result.play_time).toBe('60-90 min');
    });

    it('clears player_count/play_time for every other type', () => {
      const result = buildGameSavePayload(baseForm({ item_type: 'game', player_count: '3-4', play_time: '60-90 min' }), 'USD');
      expect(result.player_count).toBe('');
      expect(result.play_time).toBe('');
    });
  });

  it('parses trophy_completion and clamps it into 0-100, but only for games', () => {
    expect(buildGameSavePayload(baseForm({ item_type: 'game', trophy_completion: '150' }), 'USD').trophy_completion).toBe(100);
    expect(buildGameSavePayload(baseForm({ item_type: 'game', trophy_completion: '-10' }), 'USD').trophy_completion).toBe(0);
    expect(buildGameSavePayload(baseForm({ item_type: 'game', trophy_completion: '42.5' }), 'USD').trophy_completion).toBe(42.5);
    expect(buildGameSavePayload(baseForm({ item_type: 'console', trophy_completion: '42.5' }), 'USD').trophy_completion).toBeNull();
  });

  it('parses release_year as an integer and is never type-gated', () => {
    expect(buildGameSavePayload(baseForm({ item_type: 'funko_pop', release_year: '1999' }), 'USD').release_year).toBe(1999);
    expect(buildGameSavePayload(baseForm({ release_year: '' }), 'USD').release_year).toBeNull();
  });
});

// @vitest-environment jsdom
//
// ROADMAP.md item 15's second half: real component rendering, not just
// extracted pure-logic functions. This is a deliberately narrow first
// slice — GameModal's Type selector is the single highest-value thing to
// cover, because every past regression this project has actually found
// in this file lived in exactly this territory: a field block or control
// built against one item_type's assumptions quietly leaking into (or
// missing from) another. The board_game Copy-selector bug fixed
// alongside Action Figure's own build (see CHANGELOG.md, Dec 2026) is the
// clearest example — a test shaped like these would have caught it
// immediately instead of needing a manual read-through to notice.
//
// Supabase is stubbed, not real — GameModal calls createClient() on
// every render and fires a debounced community-title-search query
// through it, but nothing here types a long enough title to trigger that
// debounce, so the stub just needs to exist and not throw.
import { describe, expect, it, vi } from 'vitest';
import { act, cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, beforeEach } from 'vitest';
import GameModal from './GameModal';

vi.mock('@/lib/supabaseClient', () => {
  const chainable = {
    select: () => chainable,
    eq: () => chainable,
    neq: () => chainable,
    ilike: () => chainable,
    limit: () => chainable,
    then: (resolve) => resolve({ data: [], error: null }),
  };
  return {
    createClient: () => ({
      from: () => chainable,
    }),
  };
});

afterEach(cleanup);

function renderModal(overrides = {}) {
  return render(
    <GameModal
      game={null}
      duplicateOf={null}
      duplicateSource={null}
      currency="GBP"
      userId="test-user"
      onClose={() => {}}
      onSave={async () => ({ ok: true })}
      onDelete={async () => {}}
      onDuplicate={() => {}}
      suggestions={{}}
      existingItems={[]}
      onTypeUsed={() => {}}
      {...overrides}
    />
  );
}

function selectType(value) {
  fireEvent.change(screen.getByLabelText('Type'), { target: { value } });
}

describe('GameModal — Type selector switches the right field block in and out', () => {
  it('defaults to Video Game, showing the Copy (Physical/Digital) selector', () => {
    renderModal();
    expect(screen.getByLabelText('Type').value).toBe('game');
    expect(screen.getByLabelText('Copy')).toBeTruthy();
  });

  it('shows Board Game fields and hides Copy when Board Game is selected', () => {
    renderModal();
    selectType('board_game');
    expect(screen.getByPlaceholderText('e.g. Klaus Teuber')).toBeTruthy(); // Designer
    expect(screen.getByPlaceholderText('e.g. 3-4')).toBeTruthy(); // Players
    expect(screen.getByPlaceholderText('e.g. 60-90 min')).toBeTruthy(); // Play time
    // Regression guard: board games save as Physical unconditionally
    // (lib/buildGameSavePayload.js), so showing a Copy selector here is a
    // real UI/save-logic mismatch, not a cosmetic nit — this is the exact
    // bug found and fixed alongside the Action Figure build (Dec 2026).
    expect(screen.queryByLabelText('Copy')).toBeNull();
  });

  it('shows Action Figure fields and hides Copy when Action Figure is selected', () => {
    renderModal();
    selectType('action_figure');
    expect(screen.getByPlaceholderText('e.g. Marvel Legends, Star Wars: The Black Series')).toBeTruthy(); // Line / series
    expect(screen.getByPlaceholderText('e.g. F5476')).toBeTruthy(); // Item #
    expect(screen.getByPlaceholderText('e.g. Hasbro, McFarlane Toys, NECA, Hot Toys')).toBeTruthy(); // Brand
    expect(screen.getByPlaceholderText('e.g. 6-inch, 1/6 scale, 1/12 scale')).toBeTruthy(); // Scale
    // Same regression guard as board games above — action figures are
    // also force-locked to Physical in buildGameSavePayload.js.
    expect(screen.queryByLabelText('Copy')).toBeNull();
  });

  it('hides Board Game and Action Figure fields once switched to a different type', () => {
    renderModal();
    selectType('board_game');
    expect(screen.getByPlaceholderText('e.g. Klaus Teuber')).toBeTruthy();
    selectType('manga');
    expect(screen.queryByPlaceholderText('e.g. Klaus Teuber')).toBeNull();
    expect(screen.queryByPlaceholderText('e.g. Marvel Legends, Star Wars: The Black Series')).toBeNull();
  });

  it('shows the exclusive/variant checkbox for Action Figure, matching Funko/LEGO/cards', () => {
    renderModal();
    selectType('action_figure');
    expect(screen.getByLabelText('This is an exclusive / special variant')).toBeTruthy();
  });
});

// Broader coverage, one row per item_type — the Board Game/Action Figure
// tests above are deliberately kept as their own named tests (they're
// tied to a real, already-shipped bug), but every other type gets the
// same two checks here: (1) a field/label unique to that type actually
// renders, confirming its own block didn't silently stop showing, and
// (2) the Copy (Physical/Digital) selector's visibility matches
// lib/buildGameSavePayload.js's own force-to-Physical set exactly — console,
// funko_pop, lego, vhs, board_game, and action_figure force Physical and
// hide Copy; every other type keeps showing it. Keeping these two lists
// in sync is exactly the kind of thing a silent regression could break
// for a type nobody happens to manually click through after a change.
describe('GameModal — every item type shows its own fields with the right Copy visibility', () => {
  it.each([
    ['comic', 'Series', true],
    ['trading_card', 'Set / expansion', true],
    ['vinyl', 'Artist', true],
    ['book', 'Author', true],
    ['dvd', 'Director', true],
    ['vhs', 'Director', false],
    ['cd', 'Artist', true],
    ['console', 'Manufacturer', false],
    ['funko_pop', 'Pop! #', false],
    ['lego', 'Set number', false],
    ['manga', 'Series', true],
  ])('%s: shows its own "%s" field, Copy shown = %s', (itemType, labelText, copyShown) => {
    renderModal();
    selectType(itemType);
    expect(screen.getByLabelText(labelText)).toBeTruthy();
    if (copyShown) {
      expect(screen.getByLabelText('Copy')).toBeTruthy();
    } else {
      expect(screen.queryByLabelText('Copy')).toBeNull();
    }
  });
});

// ROADMAP item 30 (Pro tier): condition-photo cap is one of the real,
// substantive Pro perks, not cosmetic — a free account stays capped at 4,
// a Pro account gets 12. This locks in the isPro prop actually changing
// MAX_PHOTOS, so a future refactor can't silently flatten the two back to
// the same number without a test noticing.
describe('GameModal — Pro raises the condition-photo cap', () => {
  const fourPhotos = ['/a.jpg', '/b.jpg', '/c.jpg', '/d.jpg'];

  it('shows the free-tier cap (4) for a non-Pro account', () => {
    renderModal({ game: { id: 'g1', item_type: 'game', condition_photos: fourPhotos }, isPro: false });
    expect(screen.getByText('Condition photos (4/4)')).toBeTruthy();
  });

  it('shows the Pro cap (12) for a Pro account with the same photos', () => {
    renderModal({ game: { id: 'g1', item_type: 'game', condition_photos: fourPhotos }, isPro: true });
    expect(screen.getByText('Condition photos (4/12)')).toBeTruthy();
  });

  it('still lets a Pro account add more past the old 4-photo cap (upload control stays visible, no upsell text)', () => {
    renderModal({ game: { id: 'g1', item_type: 'game', condition_photos: fourPhotos }, isPro: true });
    expect(document.getElementById('gm-condition-photo-file')).toBeTruthy();
    expect(screen.queryByText('Pro raises this to 12 photos per item.')).toBeNull();
  });

  it('shows the free-tier upsell hint once a non-Pro account hits its cap', () => {
    renderModal({ game: { id: 'g1', item_type: 'game', condition_photos: fourPhotos }, isPro: false });
    expect(screen.getByText('Pro raises this to 12 photos per item.')).toBeTruthy();
    expect(document.getElementById('gm-condition-photo-file')).toBeFalsy();
  });
});

// "Pulse to confirm" (see CHANGELOG.md, Dec 2026) — a successful save now
// holds the modal open for one brief confirming beat instead of vanishing
// the instant Supabase responds. jsdom has no real window.matchMedia, so
// it's stubbed here; fake timers control the setTimeout this introduces
// without actually waiting 600ms per test.
describe('GameModal — "pulse to confirm" after a successful save', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: false,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it('shows a "Saved" confirmation instead of closing immediately', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn(async () => ({}));
    renderModal({ onSave, onClose });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Save Item'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.getByText('Saved')).toBeTruthy();
    expect(onClose).not.toHaveBeenCalled();
  });

  it('calls onClose only after the confirmation pulse has held briefly', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn(async () => ({}));
    renderModal({ onSave, onClose });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Save Item'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(onClose).not.toHaveBeenCalled();
    act(() => {
      vi.advanceTimersByTime(600);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('shortens the hold under prefers-reduced-motion instead of skipping it', async () => {
    window.matchMedia = vi.fn().mockImplementation((query) => ({
      matches: true,
      media: query,
      addEventListener: () => {},
      removeEventListener: () => {},
    }));
    const onClose = vi.fn();
    const onSave = vi.fn(async () => ({}));
    renderModal({ onSave, onClose });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Save Item'));
      await Promise.resolve();
      await Promise.resolve();
    });
    act(() => {
      vi.advanceTimersByTime(150);
    });
    expect(onClose).toHaveBeenCalledTimes(1);
  });

  it('does not pulse or auto-close when the save itself fails', async () => {
    const onClose = vi.fn();
    const onSave = vi.fn(async () => ({ error: 'nope' }));
    renderModal({ onSave, onClose });
    fireEvent.change(screen.getByLabelText('Title'), { target: { value: 'Hi' } });
    await act(async () => {
      fireEvent.click(screen.getByText('Save Item'));
      await Promise.resolve();
      await Promise.resolve();
    });
    expect(screen.queryByText('Saved')).toBeNull();
    act(() => {
      vi.advanceTimersByTime(1000);
    });
    expect(onClose).not.toHaveBeenCalled();
  });
});

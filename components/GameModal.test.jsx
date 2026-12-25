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
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach } from 'vitest';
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

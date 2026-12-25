'use client';

import Image from 'next/image';
import { getStatRows } from './GameCard';
import CategoryIcon from './CategoryIcon';

// The text-based alternative to the card mosaic — see ROADMAP.md "Screen
// readers (VoiceOver / TalkBack)": the mosaic is built cover-art-first
// (a big image with small text laid over/around it), which is a strong
// visual browsing tool but a genuinely bad fit for anyone navigating by
// keyboard or screen reader, or anyone who'd just rather scan a dense
// list than scroll past a wall of covers. A real <table> (not a div grid
// dressed up to look like one) means a screen reader announces real row/
// column structure — "row 4 of 212, My Collection table, column Value" —
// instead of silently skipping past what a sighted user sees as a title
// and a price sitting a few divs apart.
//
// Deliberately reuses GameCard.jsx's own getStatRows() rather than
// re-deriving "what's the one stat that matters for a comic vs. a trading
// card vs. a game" a second time — same function ItemDetailModal already
// shares with GameCard for exactly this reason; this is a third consumer
// of the same source of truth, not a fork of it.
export default function CollectionListView({
  games,
  currency,
  onRowClick,
  selectMode = false,
  selectedIds,
  onToggleSelect,
}) {
  return (
    <div className="collection-list-wrap">
      <table className="collection-list-table">
        <caption className="sr-only">
          Your collection, {games.length} item{games.length === 1 ? '' : 's'}
        </caption>
        <thead>
          <tr>
            {selectMode && <th scope="col" className="collection-list-select-col">Select</th>}
            <th scope="col" className="collection-list-cover-col"><span className="sr-only">Cover</span></th>
            <th scope="col">Title</th>
            <th scope="col">Details</th>
            <th scope="col">Status</th>
            <th scope="col">Value</th>
          </tr>
        </thead>
        <tbody>
          {games.map((g) => {
            // getStatRows() always ends with a Rating row and, when
            // market_price is set, a Value row right before it — pulled
            // out as their own columns here rather than repeated inline
            // the way the card mosaic shows every stat row; everything
            // else it returns becomes one "Label: value" comma list.
            const statRows = getStatRows(g, currency);
            const valueRow = statRows.find((r) => r.label === 'Value');
            const detailRows = statRows.filter((r) => r.label !== 'Value' && !r.isRating);
            const selected = selectedIds?.has(g.id);
            return (
              <tr
                key={g.id}
                className={`collection-list-row${onRowClick ? ' clickable' : ''}${selected ? ' selected' : ''}`}
                onClick={selectMode ? () => onToggleSelect?.(g.id) : () => onRowClick?.(g)}
              >
                {selectMode && (
                  <td className="collection-list-select-col" onClick={(e) => e.stopPropagation()}>
                    <input
                      type="checkbox"
                      checked={!!selected}
                      onChange={() => onToggleSelect?.(g.id)}
                      aria-label={`Select ${g.title}`}
                    />
                  </td>
                )}
                <td className="collection-list-cover-col">
                  {g.cover ? (
                    <Image src={g.cover} alt="" width={36} height={36} className="collection-list-thumb" unoptimized={g.cover.startsWith('data:')} />
                  ) : (
                    <CategoryIcon type={g.item_type} size={18} />
                  )}
                </td>
                <td className="collection-list-title-cell">
                  {onRowClick ? (
                    <button type="button" className="collection-list-title-btn" onClick={(e) => { e.stopPropagation(); onRowClick(g); }}>
                      {g.title}
                    </button>
                  ) : (
                    g.title
                  )}
                </td>
                <td className="collection-list-details-cell">
                  {detailRows.map((r) => `${r.label}: ${r.value}`).join(' · ')}
                </td>
                <td>
                  <span className={`badge ownership-badge ${g.ownership}`}>{g.ownership}</span>
                </td>
                <td>{valueRow ? valueRow.value : '—'}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );
}

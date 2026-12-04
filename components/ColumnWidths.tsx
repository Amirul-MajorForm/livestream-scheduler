'use client';

import { useLayoutEffect } from 'react';

/**
 * Drag-to-resize table columns. The table carries data-colkey (where widths are remembered, per
 * browser) and CSS uses --c1, --c2… for each column's width; the first `frozen` columns also get
 * --l2, --l3… (their sticky left offsets) so frozen columns stay lined up.
 */
const store = (key: string) => {
  try { return JSON.parse(localStorage.getItem('colw:' + key) || '{}') as Record<string, number>; } catch { return {}; }
};

function apply(table: HTMLTableElement, widths: Record<string, number>) {
  const frozen = Number(table.dataset.frozen || 0);
  Object.entries(widths).forEach(([i, w]) => table.style.setProperty('--c' + i, w + 'px'));
  // Sticky offsets: each frozen column starts where the previous ones end (measured, so defaults count too).
  const ths = Array.from(table.querySelectorAll<HTMLTableCellElement>('thead tr:first-child > th'));
  let left = 0;
  for (let i = 1; i <= frozen && i <= ths.length; i++) {
    if (i > 1) table.style.setProperty('--l' + i, left + 'px');
    left += ths[i - 1].getBoundingClientRect().width;
  }
}

/** Put once next to the table: applies remembered widths before the table is shown. */
export function ColumnWidths({ table }: { table: string }) {
  useLayoutEffect(() => {
    const t = document.querySelector<HTMLTableElement>(table);
    if (t) apply(t, store(t.dataset.colkey || table));
  });
  return null;
}

/** The drag handle inside a header cell. Double-click puts the column back to its normal width. */
export function ColGrip({ col }: { col: number }) {
  return (
    <span className="col-grip" role="separator" aria-orientation="vertical" aria-label="Drag to resize this column (double-click to reset)"
      title="Drag to resize · double-click to reset"
      onClick={e => { e.preventDefault(); e.stopPropagation(); }}
      onDoubleClick={e => {
        const table = (e.currentTarget.closest('table') as HTMLTableElement);
        const key = table.dataset.colkey || '';
        const w = store(key); delete w[col];
        table.style.removeProperty('--c' + col);
        try { localStorage.setItem('colw:' + key, JSON.stringify(w)); } catch { /* ignore */ }
        apply(table, w);
      }}
      onPointerDown={e => {
        e.preventDefault(); e.stopPropagation();
        const grip = e.currentTarget;
        const th = grip.closest('th') as HTMLTableCellElement, table = grip.closest('table') as HTMLTableElement;
        const key = table.dataset.colkey || '';
        const startX = e.clientX, startW = th.getBoundingClientRect().width;
        const widths = store(key);
        grip.setPointerCapture(e.pointerId);
        document.body.classList.add('col-resizing');
        const move = (ev: PointerEvent) => {
          widths[col] = Math.max(44, Math.round(startW + ev.clientX - startX));
          apply(table, widths);
        };
        const up = () => {
          grip.removeEventListener('pointermove', move); grip.removeEventListener('pointerup', up); grip.removeEventListener('pointercancel', up);
          document.body.classList.remove('col-resizing');
          try { localStorage.setItem('colw:' + key, JSON.stringify(widths)); } catch { /* ignore */ }
        };
        grip.addEventListener('pointermove', move); grip.addEventListener('pointerup', up); grip.addEventListener('pointercancel', up);
      }} />
  );
}

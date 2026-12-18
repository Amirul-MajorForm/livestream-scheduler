'use client';

import { useRef, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { moveStream } from '@/app/admin/actions';

/**
 * Wraps the room calendar table: streams (elements with data-sid) can be dragged onto another cell
 * (data-date, data-start, data-room) to move them to that day, slot and room. Length, host, brand
 * and platform stay the same; the page refreshes so warnings are re-checked.
 */
export default function RoomDrag({ runId, children }: { runId: number; children: React.ReactNode }) {
  const router = useRouter();
  const [msg, setMsg] = useState<{ text: string; bad?: boolean } | null>(null);
  const [pending, start] = useTransition();
  const drag = useRef<{ id: number; confirmed: boolean; label: string } | null>(null);
  const over = useRef<HTMLElement | null>(null);

  const cellOf = (t: EventTarget | null) => (t as HTMLElement | null)?.closest?.('td[data-room]') as HTMLElement | null;
  const mark = (el: HTMLElement | null) => {
    if (over.current === el) return;
    over.current?.classList.remove('drop-on');
    el?.classList.add('drop-on');
    over.current = el;
  };

  return (
    <div className={'room-drag' + (pending ? ' busy' : '')}
      onDragStart={e => {
        const el = (e.target as HTMLElement).closest?.('[data-sid]') as HTMLElement | null;
        if (!el) return;
        drag.current = { id: Number(el.dataset.sid), confirmed: el.dataset.confirmed === '1', label: el.dataset.label || 'this stream' };
        e.dataTransfer.effectAllowed = 'move';
        e.dataTransfer.setData('text/plain', el.dataset.sid || '');
        el.classList.add('dragging');
      }}
      onDragEnd={e => { (e.target as HTMLElement).classList?.remove('dragging'); mark(null); }}
      onDragOver={e => {
        const cell = cellOf(e.target);
        if (!drag.current || !cell) return mark(null);
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        mark(cell);
      }}
      onDragLeave={e => { if (!(e.currentTarget as HTMLElement).contains(e.relatedTarget as Node)) mark(null); }}
      onDrop={e => {
        const cell = cellOf(e.target);
        const d = drag.current;
        mark(null); drag.current = null;
        if (!cell || !d) return;
        e.preventDefault();
        const { date, start: st, room } = cell.dataset as { date: string; start: string; room: string };
        if (d.confirmed && !window.confirm(`${d.label} is confirmed. Move it anyway?\n\nIt stays confirmed. If its invite was sent, the Invites bar will offer an update.`)) return;
        start(async () => {
          const r = await moveStream(runId, d.id, date, Number(st), room);
          setMsg(r.ok ? (r.message ? { text: r.message } : null) : { text: r.error || 'Could not move it.', bad: true });
          router.refresh();
        });
      }}>
      {msg && <p className={'drag-msg' + (msg.bad ? ' bad' : '')} role="status">{msg.text}</p>}
      {children}
    </div>
  );
}

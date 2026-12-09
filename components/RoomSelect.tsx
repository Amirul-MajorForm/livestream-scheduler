'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

type Save = (runId: number, id: number, room: string) => Promise<{ ok: boolean; error?: string }>;

/**
 * The Room cell: a dropdown of the rooms (from Brands, rooms & team), tinted in the room's colour.
 * Saves straight away without reloading the page.
 */
export default function RoomSelect({ runId, id, value, rooms, colors, save, label }: {
  runId: number; id: number; value: string; rooms: string[]; colors: Record<string, string>; save: Save; label: string;
}) {
  const router = useRouter();
  const [room, setRoom] = useState(value);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const options = [...new Set([...rooms, ...(value && !rooms.some(r => r.toLowerCase() === value.toLowerCase()) ? [value] : [])])];
  const color = colors[room.toLowerCase()];
  return (
    <>
      <select className={'room-select' + (room ? '' : ' none') + (busy ? ' busy' : '')} value={room} aria-label={label} disabled={busy}
        style={color ? ({ '--bc': color } as React.CSSProperties) : undefined}
        onChange={async e => {
          const next = e.target.value, before = room;
          setRoom(next); setBusy(true); setError('');
          const res = await save(runId, id, next).catch(() => ({ ok: false, error: 'Could not save. Try again.' }));
          setBusy(false);
          if (!res.ok) { setRoom(before); setError(res.error || 'Could not save'); return; }
          router.refresh(); window.dispatchEvent(new Event('activity-changed'));
        }}>
        <option value="">No room</option>
        {options.map(r => <option key={r} value={r}>{r}</option>)}
      </select>
      {error && <span className="badge bad small" style={{ marginLeft: 4 }}>{error}</span>}
    </>
  );
}

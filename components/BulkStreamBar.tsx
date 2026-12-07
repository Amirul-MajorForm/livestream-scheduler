'use client';

import { useCount } from './BulkSelect';

/**
 * Floating bar for bulk edits on the schedule table: appears once rows are ticked. The row
 * checkboxes belong to the form via form="bulk-streams".
 */
export default function BulkStreamBar({ canStatus, rooms, team }: { canStatus: boolean; rooms: string[]; team: string[] }) {
  const { checked } = useCount('bulk-streams');
  const untick = () => {
    const form = document.getElementById('bulk-streams') as HTMLFormElement | null;
    if (!form) return;
    Array.from(form.elements).forEach(e => { const i = e as HTMLInputElement; if (i.name === 'ids') i.checked = false; });
    document.dispatchEvent(new Event('bulk-select'));
  };
  if (!checked) return null;
  return (
    <div className="bulk-float" role="region" aria-label="Bulk edit">
      <strong>{checked} ticked</strong>
      {canStatus && (
        <select name="status" form="bulk-streams" defaultValue="" aria-label="Status for ticked rows">
          <option value="">Status: no change</option>
          <option value="confirmed">Set to Confirmed</option>
          <option value="tentative">Set to Tentative</option>
        </select>
      )}
      <select name="room" form="bulk-streams" defaultValue="__keep" aria-label="Room for ticked rows">
        <option value="__keep">Room: no change</option>
        {rooms.map(r => <option key={r} value={r}>{r}</option>)}
        <option value="">No room</option>
      </select>
      <select name="admin" form="bulk-streams" defaultValue="__keep" aria-label="Admin for ticked rows">
        <option value="__keep">Admin: no change</option>
        {team.map(n => <option key={n} value={'add:' + n}>Add {n}</option>)}
        <option value="__clear">Clear admins</option>
      </select>
      <button type="submit" form="bulk-streams" className="primary">Apply</button>
      <button type="submit" form="bulk-streams" name="op" value="remove" className="link danger"
        onClick={e => { if (!confirm(`Remove ${checked} ticked stream(s) from this version? Confirmed ones are kept.`)) e.preventDefault(); }}>Remove</button>
      <button type="button" className="link" onClick={untick}>Untick all</button>
    </div>
  );
}

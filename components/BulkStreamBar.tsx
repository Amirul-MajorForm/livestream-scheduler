'use client';

import { CANCELLED_BY } from '@/lib/cancel';
import { useState } from 'react';
import { useCount } from './BulkSelect';
import { sendCalendarInvitesFor } from '@/app/admin/actions';

/**
 * Floating bar for bulk edits on the schedule table: appears once rows are ticked. The row
 * checkboxes belong to the form via form="bulk-streams".
 */
type Opts = {
  canStatus: boolean; rooms: string[]; team: string[];
  hosts: { id: number; name: string; active: boolean }[]; brands: string[]; sales: string[]; platforms: string[];
  minDate: string; maxDate: string;
  /** Published version with Google Calendar set up: offer sending invites for the ticked rows. */
  invites?: boolean;
};

export default function BulkStreamBar({ canStatus, rooms, team, hosts, brands, sales, platforms, minDate, maxDate, invites }: Opts) {
  const { checked } = useCount('bulk-streams');
  const [more, setMore] = useState(false);
  const [status, setStatus] = useState('');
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
        <select name="status" form="bulk-streams" value={status} onChange={e => setStatus(e.target.value)} aria-label="Status for ticked rows">
          <option value="">Status: no change</option>
          <option value="confirmed">Set to Confirmed</option>
          <option value="tentative">Set to Tentative</option>
          <option value="cancelled">Set to Cancelled</option>
        </select>
      )}
      {canStatus && status === 'cancelled' && (
        <>
          <select name="cancelled_by" form="bulk-streams" required defaultValue="" aria-label="Who cancelled these streams">
            <option value="" disabled>Cancelled by…</option>
            {CANCELLED_BY.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
          </select>
          <input name="reason" form="bulk-streams" placeholder="Reason (optional)" maxLength={500} aria-label="Why these streams are cancelled" className="bulk-reason" />
        </>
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
      <button type="button" className="link" onClick={() => setMore(m => !m)} aria-expanded={more}>{more ? 'Fewer fields' : 'More fields'}</button>
      {more && (
        <div className="bulk-more">
          <select name="period" form="bulk-streams" defaultValue="" aria-label="Period for ticked rows">
            <option value="">Period: no change</option>
            <option value="BAU">BAU</option>
            <option value="MEGA">MEGA</option>
          </select>
          <select name="sale" form="bulk-streams" defaultValue="__keep" aria-label="Sale for ticked rows">
            <option value="__keep">Sale: no change</option>
            {sales.map(x => <option key={x} value={x}>{x}</option>)}
            <option value="">No sale</option>
          </select>
          <select name="hostId" form="bulk-streams" defaultValue="__keep" aria-label="Host for ticked rows">
            <option value="__keep">Host: no change</option>
            {hosts.filter(h => h.active).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
            <option value="">No host</option>
          </select>
          <select name="brand" form="bulk-streams" defaultValue="" aria-label="Brand for ticked rows">
            <option value="">Brand: no change</option>
            {brands.map(b => <option key={b} value={b}>{b}</option>)}
          </select>
          <select name="platform" form="bulk-streams" defaultValue="" aria-label="Platform for ticked rows">
            <option value="">Platform: no change</option>
            {platforms.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <label className="bulk-field">Date <input type="date" name="date" form="bulk-streams" min={minDate} max={maxDate} /></label>
          <label className="bulk-field">Start <input name="start" form="bulk-streams" className="hhmm" placeholder="20:00" pattern="[0-2]?[0-9]:[0-5][0-9]" title="24-hour, e.g. 20:00. Blank = no change. If you only change the start, the length stays the same." /></label>
          <label className="bulk-field">End <input name="end" form="bulk-streams" className="hhmm" placeholder="22:00" pattern="[0-2]?[0-9]:[0-5][0-9]" title="24-hour, e.g. 22:00 (00:00 = midnight). Blank = no change." /></label>
          <span className="muted small">Blank means no change. Confirmed rows stay confirmed.</span>
        </div>
      )}
      <button type="submit" form="bulk-streams" className="primary">Apply</button>
      <button type="submit" form="bulk-streams" name="op" value="remove" className="link danger"
        onClick={e => { if (!confirm(`Remove ${checked} ticked stream(s) from this version? Confirmed ones are removed too, and their calendar invites cancelled.`)) e.preventDefault(); }}>Remove</button>
      {invites && (
        <button type="submit" form="bulk-streams" formAction={sendCalendarInvitesFor} className="bulk-invite"
          title="Send Google Calendar invites (or updates) for the ticked confirmed streams only"
          onClick={e => { if (!confirm(`Send calendar invites for the ${checked} ticked stream(s)? Only confirmed, upcoming streams whose host has a login email are sent.`)) e.preventDefault(); }}>Send invites</button>
      )}
      <button type="button" className="link" onClick={untick}>Untick all</button>
    </div>
  );
}

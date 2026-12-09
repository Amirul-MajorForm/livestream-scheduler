/**
 * Pure planning for host calendar invites (no database or Google calls, so it can be tested):
 * which events to create, update (time, room, guests… changed) or cancel.
 */
export interface Wanted { key: string; date: string; sig: string; attendees: string[]; body: unknown }
export interface Sent { key: string; date: string; sig: string; event_id: string }

export function planInvites(wanted: Wanted[], sent: Sent[], today: string) {
  const had = new Map(sent.map(s => [s.key, s]));
  const want = new Set(wanted.map(w => w.key));
  const create = wanted.filter(w => !had.has(w.key));
  const update = wanted.filter(w => had.has(w.key) && had.get(w.key)!.sig !== w.sig).map(w => ({ ...w, event_id: had.get(w.key)!.event_id }));
  // Streams no longer confirmed (or gone): cancel, unless they're already in the past.
  const cancel = sent.filter(s => !want.has(s.key) && s.date >= today);
  return { create, update, cancel };
}

/** "2026-12-01", 1290 (21:30) -> "2026-12-01T21:30:00"; minutes past midnight roll into the next day. */
export function localDateTime(date: string, min: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCMinutes(min);
  return d.toISOString().slice(0, 19);
}

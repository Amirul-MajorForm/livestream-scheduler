/**
 * Pure planning for host calendar invites (no database or Google calls, so it can be tested):
 * which events to create, update (time, room, guests… changed) or cancel.
 *
 * An existing Google event is reused wherever possible, so hosts keep one invite per stream:
 * - same stream (same key): patched in place;
 * - a stream that "moved" (new time, date, brand or platform, e.g. after publishing another
 *   version or re-importing the sheet) is paired with the dropped invite of the same host(s) and
 *   patched too, instead of cancelling one and sending a new one.
 * Updates are quiet (no email) unless the guest list changed.
 * Invites of streams marked Cancelled (`cancelledKeys`) are never reused: they are always cancelled.
 */
export interface Wanted { key: string; date: string; sig: string; attendees: string[]; body: unknown }
export interface Sent { key: string; date: string; sig: string; event_id: string; attendees?: string[] | null }
export interface Update extends Wanted { event_id: string; fromKey: string; notify: boolean }

const same = (a?: string[] | null, b?: string[] | null) =>
  !!a && !!b && a.length === b.length && [...a].sort().join(',') === [...b].sort().join(',');
// key = date|start_min|brand|platform
const brandOf = (key: string) => key.split('|').slice(2).join('|');

export function planInvites(wanted: Wanted[], sent: Sent[], today: string, cancelledKeys: Set<string> = new Set()) {
  const had = new Map(sent.map(s => [s.key, s]));
  const want = new Set(wanted.map(w => w.key));
  const update: Update[] = wanted.filter(w => had.has(w.key) && had.get(w.key)!.sig !== w.sig).map(w => {
    const h = had.get(w.key)!;
    return { ...w, event_id: h.event_id, fromKey: w.key, notify: !same(h.attendees, w.attendees) };
  });
  // Invites whose stream is gone (only future ones: the past is left alone).
  const dropped = sent.filter(s => !want.has(s.key) && s.date >= today && !cancelledKeys.has(s.key));
  const cancelled = sent.filter(s => !want.has(s.key) && s.date >= today && cancelledKeys.has(s.key));
  const create: Wanted[] = [];
  for (const w of wanted.filter(w => !had.has(w.key))) {
    // Reuse a dropped invite for the same host(s): same day first, then same brand and platform.
    const i = [
      dropped.findIndex(d => same(d.attendees, w.attendees) && d.date === w.date),
      dropped.findIndex(d => same(d.attendees, w.attendees) && brandOf(d.key) === brandOf(w.key)),
    ].find(x => x >= 0);
    if (i == null) { create.push(w); continue; }
    const d = dropped.splice(i, 1)[0];
    update.push({ ...w, event_id: d.event_id, fromKey: d.key, notify: false });
  }
  return { create, update, cancel: [...cancelled, ...dropped] };
}

/** "2026-12-01", 1290 (21:30) -> "2026-12-01T21:30:00"; minutes past midnight roll into the next day. */
export function localDateTime(date: string, min: number) {
  const d = new Date(date + 'T00:00:00Z');
  d.setUTCMinutes(min);
  return d.toISOString().slice(0, 19);
}

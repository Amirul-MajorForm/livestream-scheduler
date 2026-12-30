/**
 * Double bookings in a schedule: the same room, phone, laptop or host on two streams at overlapping times.
 * Admins aren't checked: one admin can look after several streams at once.
 */
export type ClashKind = 'room' | 'phone' | 'computer' | 'host';
export interface ClashStream { id: number; date: string; start_min: number; end_min: number; brand: string; status?: string;
  host: string; room: string; phones: string[]; computer: string }
export interface Clash { kind: ClashKind; name: string; date: string; a: ClashStream; b: ClashStream }

export const CLASH_LABEL: Record<ClashKind, string> = { room: 'Rooms', phone: 'Phones', computer: 'Laptops', host: 'Hosts' };

export function findClashes(streams: ClashStream[]): Clash[] {
  const out: Clash[] = [];
  const live = streams.filter(s => s.status !== 'cancelled').sort((x, y) => x.date.localeCompare(y.date) || x.start_min - y.start_min || x.id - y.id);
  const values = (s: ClashStream, k: ClashKind): string[] =>
    k === 'room' ? [s.room] : k === 'phone' ? s.phones : k === 'computer' ? [s.computer] : [s.host];
  for (const kind of ['room', 'phone', 'computer', 'host'] as ClashKind[]) {
    for (let i = 0; i < live.length; i++) {
      const a = live[i];
      for (let j = i + 1; j < live.length; j++) {
        const b = live[j];
        if (b.date !== a.date || b.start_min >= a.end_min) { if (b.date !== a.date) break; continue; }
        const av = values(a, kind).map(v => v.trim()).filter(Boolean);
        const bv = new Set(values(b, kind).map(v => v.trim().toLowerCase()).filter(Boolean));
        for (const name of av) if (bv.has(name.toLowerCase())) out.push({ kind, name, date: a.date, a, b });
      }
    }
  }
  return out;
}

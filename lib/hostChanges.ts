import 'server-only';
import { one, query } from './db';
import { streamKey } from './streamLog';
import { fmtDate, fmtRange } from './format';

interface S { id: number; date: string; start_min: number; end_min: number; brand: string; platform: string; room: string; status?: string; period: string; sale: string }
type Snap = Record<string, { end: number; room: string; status: string; period: string; sale: string; label: string }>;

const snapOf = (streams: S[]): Snap => Object.fromEntries(streams.map(s => [streamKey(s), {
  end: s.end_min, room: s.room || '', status: s.status || 'tentative', period: s.period, sale: s.sale || '',
  label: `${fmtDate(String(s.date).slice(0, 10))} ${fmtRange(s.start_min, s.end_min)} ${s.brand} (${s.platform})`,
}]));

export interface HostChanges {
  /** stream id -> 'new' or what changed */
  byId: Map<number, { kind: 'new' | 'changed'; what: string[] }>;
  removed: string[];
  since: string | null;
}

/**
 * Compares a host's streams for a month with what they last acknowledged. The first time a host
 * opens a month nothing is highlighted: today's schedule just becomes the starting point.
 */
export async function hostChanges(hostId: number, monthId: number, streams: S[]): Promise<HostChanges> {
  const row = await one('SELECT snapshot, seen_at FROM host_seen_streams WHERE host_id = $1 AND month_id = $2', [hostId, monthId]);
  if (!row) {
    await saveSeen(hostId, monthId, streams);
    return { byId: new Map(), removed: [], since: null };
  }
  const old = row.snapshot as Snap;
  const byId: HostChanges['byId'] = new Map();
  const keys = new Set<string>();
  for (const s of streams) {
    const k = streamKey(s); keys.add(k);
    const o = old[k];
    if (!o) { byId.set(s.id, { kind: 'new', what: [] }); continue; }
    const what: string[] = [];
    if (o.end !== s.end_min) what.push('time');
    if (o.room !== (s.room || '')) what.push('room');
    if (o.status !== (s.status || 'tentative')) what.push(s.status === 'confirmed' ? 'now confirmed' : s.status === 'cancelled' ? 'cancelled' : 'back to tentative');
    if (o.period !== s.period || o.sale !== (s.sale || '')) what.push('sale');
    if (what.length) byId.set(s.id, { kind: 'changed', what });
  }
  const removed = Object.entries(old).filter(([k]) => !keys.has(k)).map(([, v]) => v.label);
  return { byId, removed, since: new Date(row.seen_at).toISOString() };
}

export async function saveSeen(hostId: number, monthId: number, streams: S[]) {
  await query(`INSERT INTO host_seen_streams (host_id, month_id, snapshot) VALUES ($1, $2, $3)
    ON CONFLICT (host_id, month_id) DO UPDATE SET snapshot = EXCLUDED.snapshot, seen_at = now()`, [hostId, monthId, JSON.stringify(snapOf(streams))]);
}

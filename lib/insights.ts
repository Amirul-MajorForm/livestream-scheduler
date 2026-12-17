import 'server-only';
import { query, one } from '@/lib/db';
import { getRules } from '@/lib/settings';
import { streamKey } from '@/lib/streamLog';
import { todaySG } from '@/lib/availabilityAccess';
import { buildHistory, suggestMoves, CONF_RANK, type Confidence, type Suggestion, type BrandHistory } from '@/lib/insightsCore';

export type { Suggestion, Confidence };

const iso = (d: unknown) => (d instanceof Date ? d.toISOString() : String(d)).slice(0, 10);

/** Past sales per brand and period (BAU or Mega), from before today. */
export async function loadHistory(): Promise<Map<string, BrandHistory>> {
  const rows = await query(`SELECT brand, period, date, start_min, end_min, coalesce(tiktok_gmv,0) + coalesce(shopee_gmv,0) AS gmv
    FROM stream_sales WHERE upper(period) IN ('BAU', 'MEGA') AND date < $1`, [todaySG()]);
  return buildHistory(rows.map(r => ({ brand: String(r.brand), period: String(r.period), date: iso(r.date), start_min: Number(r.start_min), end_min: Number(r.end_min), gmv: Number(r.gmv) })));
}

/**
 * Suggested moves for a schedule version, plus what was already applied or dismissed. Streams with an
 * applied move are left alone; dismissed suggestions stay hidden while the stream is where it was.
 */
export async function loadSuggestions(runId: number) {
  const run = await one('SELECT r.id, r.month_id, m.year, m.month FROM schedule_runs r JOIN months m ON m.id = r.month_id WHERE r.id = $1', [runId]);
  if (!run) return { suggestions: [] as Suggestion[], applied: [] as any[], history: new Map<string, BrandHistory>(), pastCount: 0 };
  const first = `${run.year}-${String(run.month + 1).padStart(2, '0')}-01`;
  const days = new Date(Date.UTC(run.year, run.month + 1, 0)).getUTCDate();
  const dates = Array.from({ length: days }, (_, i) => `${first.slice(0, 8)}${String(i + 1).padStart(2, '0')}`);
  const [streams, hosts, rooms, sales, avail, devices, actions, history, rules, past, commits] = await Promise.all([
    query('SELECT * FROM scheduled_streams WHERE run_id = $1', [runId]),
    query('SELECT id, gender, allowed_rooms FROM hosts'),
    query('SELECT name, status FROM rooms ORDER BY sort_order, id'),
    query('SELECT day, name FROM sale_days WHERE month_id = $1', [run.month_id]),
    query('SELECT host_id, date, hour FROM availability WHERE date BETWEEN $1 AND $2', [dates[0], dates[dates.length - 1]]),
    query('SELECT stream_key, phone, computer FROM stream_devices WHERE month_id = $1', [run.month_id]),
    query('SELECT * FROM suggestion_actions WHERE run_id = $1 ORDER BY created_at', [runId]),
    loadHistory(),
    getRules(),
    one(`SELECT count(*)::int AS n, min(date) AS a, max(date) AS b FROM stream_sales WHERE upper(period) IN ('BAU', 'MEGA') AND date < $1`, [todaySG()]),
    query(`SELECT b.name AS brand, c.platform, c.sale FROM commitments c JOIN brands b ON b.id = c.brand_id WHERE c.month_id = $1 AND c.period = 'mega' AND c.qty > 0`, [run.month_id]),
  ]);
  const saleByDate = new Map(sales.map(x => [`${first.slice(0, 8)}${String(x.day).padStart(2, '0')}`, String(x.name)]));
  const salesOf = (list: string) => list.split(',').map(x => x.trim().toLowerCase()).filter(Boolean);
  // A Mega stream may move only to sale days that every commitment line it counts toward also covers,
  // so the move can't shift it from one commitment to another.
  const megaSalesFor = (st: { brand: string; platform: string; sale?: string; date: string }) => {
    const cur = String(st.sale || saleByDate.get(st.date) || '');
    const lines = commits.filter(c => String(c.brand).toLowerCase() === st.brand.toLowerCase()
      && String(c.platform).toLowerCase() === st.platform.toLowerCase() && salesOf(c.sale).includes(cur.toLowerCase()));
    if (!lines.length) return new Set([cur]);
    const ok = [...saleByDate.values()].filter(n => lines.every(l => salesOf(l.sale).includes(n.toLowerCase())));
    return new Set(ok);
  };
  const free = new Set(avail.map(a => `${a.host_id}|${iso(a.date)}|${a.hour}`));
  const dev = new Map(devices.map(d => [d.stream_key as string, d]));
  const plan = streams.map(s => ({
    id: s.id, date: iso(s.date), start_min: s.start_min, end_min: s.end_min, brand: s.brand, platform: s.platform,
    host_id: s.host_id, host_name: s.host_name, room: s.room || '', status: s.status, period: s.period, fixed: !!s.fixed,
    phone: dev.get(streamKey(s))?.phone || '', computer: dev.get(streamKey(s))?.computer || '', sale: s.sale || '',
  }));
  // Latest action per stream decides: applied (and not undone) streams are skipped; dismissed ones are
  // hidden only while the stream still sits where it was when dismissed.
  const latest = new Map<number, any>();
  actions.forEach(a => latest.set(a.stream_id, a));
  const applied = [...latest.values()].filter(a => a.action === 'applied');
  const dismissed = [...latest.values()].filter(a => a.action === 'dismissed');
  const skip = new Set(applied.map(a => a.stream_id as number));
  const suggestions = suggestMoves({
    streams: plan, history, rules: rules as any,
    hosts: new Map(hosts.map(h => [h.id, { id: h.id, gender: String(h.gender || '').toLowerCase(), allowedRooms: h.allowed_rooms?.length ? h.allowed_rooms : null }])),
    rooms: rooms.map(r => ({ name: String(r.name), status: String(r.status) })),
    saleByDate, megaSalesFor, dates, today: todaySG(), skip,
    available: (hostId, date, start, end) => {
      for (let h = Math.floor(start / 60); h < Math.ceil(end / 60); h++) if (!free.has(`${hostId}|${date}|${h}`)) return false;
      return true;
    },
  }).filter(sg => !dismissed.some(d => d.stream_id === sg.streamId && iso(d.from_date) === sg.from.date && d.from_start === sg.from.start_min));
  const byId = new Map(plan.map(p => [p.id, p]));
  return {
    suggestions, history,
    applied: applied.map(a => ({ ...a, stream: byId.get(a.stream_id), from_date: iso(a.from_date), to_date: iso(a.to_date) })),
    pastCount: Number(past?.n || 0), pastFrom: past?.a ? iso(past.a) : '', pastTo: past?.b ? iso(past.b) : '',
  };
}

export const atLeast = (c: Confidence, min: Confidence) => CONF_RANK[c] >= CONF_RANK[min];

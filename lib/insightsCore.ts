/**
 * Suggestions from past sales: for each tentative BAU stream, look for a better start time or day for
 * the same host, judged by what that brand has sold per hour in the past. Pure functions, no database,
 * so it can be tested. Nothing here changes the schedule; it only proposes moves.
 */

export interface PastSale { brand: string; period: string; date: string; start_min: number; end_min: number; gmv: number }

/** History is kept per brand and period: BAU and Mega sell very differently. */
export const histKey = (brand: string, period: string) => brand.toLowerCase() + '|' + (String(period).toUpperCase() === 'MEGA' ? 'MEGA' : 'BAU');

export interface BrandHistory {
  /** Median sales per hour of all the brand's past BAU streams. */
  median: number;
  /** By start hour (0-23): median sales per hour and number of streams. Only hours with enough streams. */
  hours: Map<number, { med: number; n: number }>;
  /** By ISO weekday (1 = Monday … 7 = Sunday). Only days with enough streams. */
  days: Map<number, { med: number; n: number }>;
}

/** Fewest past streams a start hour or weekday needs before it counts at all. */
export const MIN_SAMPLES = 4;

const median = (xs: number[]) => {
  const s = [...xs].sort((a, b) => a - b);
  const m = s.length >> 1;
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
};

export const isoDow = (date: string) => { const d = new Date(date.slice(0, 10) + 'T00:00:00Z').getUTCDay(); return d === 0 ? 7 : d; };

export function buildHistory(rows: PastSale[]): Map<string, BrandHistory> {
  const by = new Map<string, { all: number[]; hours: Map<number, number[]>; days: Map<number, number[]> }>();
  for (const r of rows) {
    const hrs = (r.end_min - r.start_min) / 60;
    if (!(hrs > 0) || !(r.gmv > 0)) continue;
    const gph = r.gmv / hrs;
    const k = histKey(r.brand, r.period);
    const b = by.get(k) ?? { all: [] as number[], hours: new Map<number, number[]>(), days: new Map<number, number[]>() };
    b.all.push(gph);
    const h = Math.floor(r.start_min / 60) % 24;
    b.hours.set(h, [...(b.hours.get(h) || []), gph]);
    const d = isoDow(r.date);
    b.days.set(d, [...(b.days.get(d) || []), gph]);
    by.set(k, b);
  }
  const out = new Map<string, BrandHistory>();
  for (const [k, b] of by) {
    const pick = (m: Map<number, number[]>) => new Map([...m].filter(([, v]) => v.length >= MIN_SAMPLES).map(([x, v]) => [x, { med: median(v), n: v.length }]));
    out.set(k, { median: median(b.all), hours: pick(b.hours), days: pick(b.days) });
  }
  return out;
}

/**
 * Expected sales per hour for a brand starting at this hour on this weekday, with the streams behind it.
 * Mega days are driven by the sale, not the weekday, so they use the start time only.
 */
export function estimate(h: BrandHistory, startMin: number, date: string, useDay = true) {
  const hr = h.hours.get(Math.floor(startMin / 60) % 24);
  if (!hr) return null;
  const day = useDay ? h.days.get(isoDow(date)) : undefined;
  const factor = day && h.median > 0 ? day.med / h.median : 1;
  return { gph: hr.med * factor, nHour: hr.n, nDay: day?.n ?? 0 };
}

export type Confidence = 'high' | 'medium' | 'low';
export const CONF_RANK: Record<Confidence, number> = { high: 3, medium: 2, low: 1 };

export interface PlanStream {
  id: number; date: string; start_min: number; end_min: number; brand: string; platform: string;
  host_id: number | null; host_name: string; room: string; status: string; period: string; fixed: boolean;
  phone?: string; computer?: string; sale?: string;
}
export interface PlanHost { id: number; gender: string; allowedRooms: string[] | null }
export interface PlanRules {
  sameBrandDifferentPlatformOk: boolean; maxStreamsPerHostPerDay: number;
  fridayBau: 'avoid' | 'never' | 'allow'; lateFemale: 'avoid-alone' | 'never' | 'allow'; brandsApart: [string, string][];
}
export interface Slot { date: string; start_min: number; end_min: number; room: string; gph: number; gain: number }
export interface Suggestion {
  streamId: number; brand: string; host: string; platform: string; period: 'BAU' | 'MEGA'; sale: string;
  from: { date: string; start_min: number; end_min: number; room: string; gph: number };
  to: Slot; alternatives: Slot[];
  gain: number; gainPerHour: number; confidence: Confidence;
  kind: 'time' | 'day' | 'both';
  evidence: { nCurHour: number; nNewHour: number; nCurDay: number; nNewDay: number };
}

const platformsOf = (p: string) => p.toLowerCase().split('&').map(x => x.trim()).filter(Boolean);
const overlap = (a: { start_min: number; end_min: number }, b: { start_min: number; end_min: number }) => a.start_min < b.end_min && b.start_min < a.end_min;

/**
 * Finds better slots. `available` says whether a host can work every hour of [start, end) on a date.
 * Rooms are in preference order. Suggestions are picked greedily by gain, and each one reserves its
 * slot, so two suggestions never land on the same host time or room.
 */
export function suggestMoves(input: {
  streams: PlanStream[]; history: Map<string, BrandHistory>; hosts: Map<number, PlanHost>;
  rooms: { name: string; status: string }[]; rules: PlanRules;
  /** Sale name on each Mega day of the month (date → name). Every other date is a BAU day. */
  saleByDate: Map<string, string>;
  /** Sale names a Mega stream may move to and still count toward the same commitment. */
  megaSalesFor?: (s: PlanStream) => Set<string>;
  dates: string[];
  today: string; available: (hostId: number, date: string, start: number, end: number) => boolean;
  skip?: Set<number>;
}): Suggestion[] {
  const { history, hosts, rules } = input;
  const live = input.streams.filter(s => s.status !== 'cancelled');
  const roomOk = input.rooms.filter(r => r.status !== 'unavailable');
  const megaOf = (s: PlanStream) => String(s.period).toUpperCase() === 'MEGA';
  const candidates = live.filter(s => s.status === 'tentative' && !s.fixed && s.host_id != null
    && s.date >= input.today && !input.skip?.has(s.id) && history.has(histKey(s.brand, s.period)));

  // Every possible move, best first; then take them greedily so moves don't collide.
  const all: { s: PlanStream; slots: Slot[]; cur: ReturnType<typeof estimate> & {}; conf: Confidence; best: Slot; ev: Suggestion['evidence'] }[] = [];
  const placed = live.map(s => ({ ...s })); // the schedule as it would be after the moves taken so far

  const fits = (s: PlanStream, date: string, start: number, end: number, room: string, sched: PlanStream[]) => {
    const others = sched.filter(o => o.id !== s.id && o.date === date && o.status !== 'cancelled');
    const w = { start_min: start, end_min: end };
    const host = hosts.get(s.host_id!);
    const mine = others.filter(o => o.host_id === s.host_id);
    if (mine.some(o => overlap(o, w)) || mine.length >= rules.maxStreamsPerHostPerDay) return false;
    if (others.some(o => overlap(o, w) && o.room && room && o.room.toLowerCase() === room.toLowerCase())) return false;
    const sameBrand = others.filter(o => overlap(o, w) && o.brand.toLowerCase() === s.brand.toLowerCase());
    if (sameBrand.length && (!rules.sameBrandDifferentPlatformOk || sameBrand.some(o => platformsOf(o.platform).some(p => platformsOf(s.platform).includes(p))))) return false;
    for (const [a, b] of rules.brandsApart) {
      const other = a.toLowerCase() === s.brand.toLowerCase() ? b : b.toLowerCase() === s.brand.toLowerCase() ? a : null;
      if (other && others.some(o => overlap(o, w) && o.brand.toLowerCase() === other.toLowerCase())) return false;
    }
    for (const dev of ['phone', 'computer'] as const) {
      const d = s[dev];
      if (d && others.some(o => overlap(o, w) && (o[dev] || '').toLowerCase() === d.toLowerCase())) return false;
    }
    if (host?.gender === 'female' && rules.lateFemale !== 'allow' && end > 22 * 60) return false;
    return true;
  };
  const roomFor = (s: PlanStream, date: string, start: number, end: number, sched: PlanStream[]) => {
    const allowed = hosts.get(s.host_id!)?.allowedRooms;
    const ok = (r: string) => !allowed || allowed.some(a => a.toLowerCase() === r.toLowerCase());
    const order = [...(s.room ? [s.room] : []), ...roomOk.filter(r => r.status !== 'last resort').map(r => r.name), ...roomOk.filter(r => r.status === 'last resort').map(r => r.name)];
    for (const r of order) if (ok(r) && fits(s, date, start, end, r, sched)) return r;
    return null;
  };

  for (const s of candidates) {
    const mega = megaOf(s);
    const h = history.get(histKey(s.brand, s.period))!;
    const cur = estimate(h, s.start_min, s.date, !mega);
    if (!cur) continue;
    const len = s.end_min - s.start_min;
    const slots: Slot[] = [];
    // BAU stays on BAU days; Mega stays on the sale days its commitment covers.
    const megaOk = mega ? (input.megaSalesFor?.(s) ?? new Set([String(s.sale || input.saleByDate.get(s.date) || '')])) : null;
    for (const date of input.dates) {
      if (date < input.today) continue;
      const sale = input.saleByDate.get(date);
      if (mega ? !(sale && megaOk!.has(sale)) : sale != null) continue;
      if (!mega && isoDow(date) === 5 && rules.fridayBau !== 'allow') continue;
      for (const hr of h.hours.keys()) {
        const start = hr * 60, end = start + len;
        if (end > 24 * 60 || (date === s.date && start === s.start_min)) continue;
        const est = estimate(h, start, date, !mega);
        if (!est) continue;
        const gainH = est.gph - cur.gph;
        if (gainH < Math.max(40, cur.gph * 0.15)) continue;
        if (!input.available(s.host_id!, date, start, end)) continue;
        const room = roomFor(s, date, start, end, live);
        if (room == null) continue;
        slots.push({ date, start_min: start, end_min: end, room, gph: est.gph, gain: gainH * len / 60 });
      }
    }
    if (!slots.length) continue;
    // A better time on the same day always comes first; another day only when that day has nothing better free.
    // Within each group, the bigger gain wins, then the nearest date.
    const away = (x: Slot) => (x.date === s.date ? 0 : 1);
    slots.sort((a, b) => (away(a) - away(b)) || (b.gain - a.gain) || a.date.localeCompare(b.date));
    const best = slots[0];
    const nh = h.hours.get(Math.floor(best.start_min / 60))!.n;
    const dayChanged = best.date !== s.date;
    const ev = { nCurHour: cur.nHour, nNewHour: nh, nCurDay: cur.nDay, nNewDay: h.days.get(isoDow(best.date))?.n ?? 0 };
    const weakest = Math.min(ev.nCurHour, ev.nNewHour, ...(!mega && dayChanged && isoDow(best.date) !== isoDow(s.date) ? [ev.nCurDay || 0, ev.nNewDay || 0] : []));
    const conf: Confidence = weakest >= 15 ? 'high' : weakest >= 8 ? 'medium' : 'low';
    all.push({ s, slots, cur, conf, best, ev });
  }

  // Hand out slots to the biggest gains first, same-day moves before moves to another day.
  all.sort((a, b) => ((a.best.date === a.s.date ? 0 : 1) - (b.best.date === b.s.date ? 0 : 1)) || (b.best.gain - a.best.gain));
  const out: Suggestion[] = [];
  for (const c of all) {
    // Re-check against moves already taken, and keep the first slot that still fits.
    const free = c.slots.filter(x => {
      const room = roomFor(c.s, x.date, x.start_min, x.end_min, placed);
      if (room == null) return false;
      x.room = room; return true;
    });
    if (!free.length) continue;
    const to = free[0];
    const p = placed.find(x => x.id === c.s.id)!;
    Object.assign(p, { date: to.date, start_min: to.start_min, end_min: to.end_min, room: to.room });
    const sameDay = to.date === c.s.date, sameTime = to.start_min === c.s.start_min;
    out.push({
      streamId: c.s.id, brand: c.s.brand, host: c.s.host_name, platform: c.s.platform,
      period: megaOf(c.s) ? 'MEGA' : 'BAU', sale: megaOf(c.s) ? String(c.s.sale || input.saleByDate.get(c.s.date) || '') : '',
      from: { date: c.s.date, start_min: c.s.start_min, end_min: c.s.end_min, room: c.s.room, gph: c.cur.gph },
      to, alternatives: free.slice(1).filter(a => a.date !== to.date || a.start_min !== to.start_min).slice(0, 2),
      gain: to.gain, gainPerHour: to.gph - c.cur.gph, confidence: to === c.best ? c.conf : c.conf === 'high' ? 'medium' : c.conf,
      kind: sameDay ? 'time' : sameTime ? 'day' : 'both', evidence: c.ev,
    });
  }
  return out;
}

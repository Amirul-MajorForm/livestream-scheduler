/**
 * Works out how to put a brand's published schedule into a partner's sheet tab, without touching
 * what the partner keys in (notes, status, GMV, checkboxes). Pure: no Google calls, so it's tested.
 *
 * A sheet row and a stream are the same stream when the date and start time match. Matched rows get
 * their schedule columns brought up to date; streams with no row are added at the bottom; rows for
 * the month that match no stream are reported, never deleted.
 */
export type Cell = string | number | boolean | null | undefined;
export interface PlanStream { date: string; start_min: number; end_min: number; host_name: string; period: string; platform: string; cancelled?: boolean }
export interface PlanInput {
  brand?: string;        // written into Brand name and Account where those are blank
  values: Cell[][];      // the tab, unformatted (dates as serial numbers), header row included
  formulas: Cell[][];    // the same range as formulas (to leave formula columns alone)
  year: number; month: number;  // month 0-11
  streams: PlanStream[];
}
export interface CellWrite { row: number; col: number; value: string | number | boolean }  // 0-based, row in the tab
export interface Plan {
  header: number; cols: Partial<Record<Key, number>>; width: number;
  updates: CellWrite[];           // cells in existing rows
  appends: (string | number | boolean | null)[][]; // whole new rows (null = leave the copied cell, e.g. a formula)
  template: number | null;        // row to copy formats and formulas from for new rows
  firstNewRow: number;            // 0-based row where new rows start
  added: PlanStream[]; changed: { s: PlanStream; what: string[] }[];
  extra: { date: string; start_min: number | null; talent: string; cancelled: boolean }[];
}

type Key = 'dates' | 'day' | 'start' | 'end' | 'talent' | 'period' | 'platform' | 'month' | 'hours' | 'brand' | 'account';
const HEAD: Record<Key, RegExp> = {
  dates: /^dates?$/, day: /^day$/, start: /^start( time)?$/, end: /^end( time)?$/, talent: /^(talent|host)$/,
  period: /^period$/, platform: /^platforms?$/, month: /^month$/, hours: /^(hours|duration)$/, brand: /^brand( name)?$/, account: /^account$/,
};
// Columns the push writes. Brand name and Account get the brand on new rows, and on existing rows only where blank.
const WRITES: Key[] = ['dates', 'day', 'start', 'end', 'talent', 'period', 'platform', 'month', 'hours'];

const MON = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];
const DAY = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const pad = (n: number) => String(n).padStart(2, '0');
const hhmm = (m: number) => `${pad(Math.floor((m % 1440) / 60))}:${pad(m % 60)}`;
const norm = (x: Cell) => String(x ?? '').trim().toLowerCase();

/** Sheets serial date (days since 30 Dec 1899) -> 'YYYY-MM-DD'. */
export function serialToIso(n: number) {
  const d = new Date(Date.UTC(1899, 11, 30) + Math.floor(n) * 86400000);
  return d.toISOString().slice(0, 10);
}
/** A date cell -> 'YYYY-MM-DD' (serial, ISO or "1 Sep" / "1 Sep 2026"; no year = the pushed month's year). */
export function cellDate(v: Cell, year: number): string | null {
  if (typeof v === 'number' && v > 20000) return serialToIso(v);
  const t = String(v ?? '').trim();
  let m = t.match(/^(\d{4})-(\d{2})-(\d{2})/); if (m) return `${m[1]}-${m[2]}-${m[3]}`;
  m = t.match(/^(\d{1,2})[\s-]+([A-Za-z]{3})[A-Za-z]*\.?(?:[\s-]+(\d{2,4}))?$/);
  if (m) {
    const mo = MON.findIndex(x => x.toLowerCase() === m![2].toLowerCase()); if (mo < 0) return null;
    const y = m[3] ? (m[3].length === 2 ? 2000 + Number(m[3]) : Number(m[3])) : year;
    return `${y}-${pad(mo + 1)}-${pad(Number(m[1]))}`;
  }
  m = t.match(/^(\d{1,2})\/(\d{1,2})\/(\d{2,4})$/);   // d/m/y
  if (m) return `${m[3].length === 2 ? 2000 + Number(m[3]) : m[3]}-${pad(Number(m[2]))}-${pad(Number(m[1]))}`;
  return null;
}
/** A time cell -> minutes (fraction of a day, or "19:00" / "7pm"). */
export function cellTime(v: Cell): number | null {
  if (typeof v === 'number') return Math.round((v % 1) * 1440);
  const t = String(v ?? '').trim().toLowerCase();
  const m = t.match(/^(\d{1,2})(?::(\d{2}))?\s*(am|pm)?$/); if (!m) return null;
  let h = Number(m[1]); if (m[3] === 'pm' && h < 12) h += 12; if (m[3] === 'am' && h === 12) h = 0;
  return h * 60 + Number(m[2] || 0);
}
export const platformText = (p: string) => { const x = p.toLowerCase(); return [x.includes('tiktok') ? 'TikTok' : '', x.includes('shopee') ? 'Shopee' : ''].filter(Boolean).join(', ') || p; };
export const periodText = (p: string) => (p || '').toUpperCase() === 'MEGA' ? 'Mega' : 'BAU';

export function planPush(inp: PlanInput): Plan {
  const { values, formulas, year, month } = inp;
  const header = values.slice(0, 6).findIndex(r => r.some(c => HEAD.dates.test(norm(c))) && r.some(c => HEAD.start.test(norm(c))));
  if (header < 0) throw new Error('Couldn’t find the header row (it needs “Dates” and “Start Time” columns).');
  const cols: Partial<Record<Key, number>> = {};
  values[header].forEach((c, i) => { for (const k of Object.keys(HEAD) as Key[]) if (cols[k] == null && HEAD[k].test(norm(c))) cols[k] = i; });
  const width = values[header].length;
  const dc = cols.dates!, sc = cols.start!;

  let last = header;   // last row with a date
  for (let r = header + 1; r < values.length; r++) if (String(values[r]?.[dc] ?? '').trim() !== '') last = r;
  const template = last > header ? last : null;
  const isFormula = (c: number) => template != null && String(formulas[template]?.[c] ?? '').startsWith('=');
  const tplVal = (c: number) => (template != null ? values[template]?.[c] : undefined);

  // What a schedule column should hold for a stream, in the form the column already uses.
  const want = (k: Key, s: PlanStream): string | number => {
    const [y, mo, d] = s.date.split('-').map(Number);
    const dow = DAY[new Date(Date.UTC(y, mo - 1, d)).getUTCDay()];
    switch (k) {
      case 'dates': return typeof tplVal(dc) === 'number' || template == null ? s.date : `'${d} ${MON[mo - 1]}`;
      case 'day': return dow;
      case 'start': return hhmm(s.start_min);
      case 'end': return hhmm(s.end_min);
      case 'talent': return s.host_name;
      case 'period': return periodText(s.period);
      case 'platform': return platformText(s.platform);
      case 'month': return typeof tplVal(cols.month!) === 'number' ? `${y}-${pad(mo)}-01` : `'${pad(mo)}-${MON[mo - 1]}`;
      case 'hours': return Math.round((s.end_min - s.start_min) / 60 * 100) / 100;
      default: return '';
    }
  };
  // Does the cell already say that? (Compares meaning, not formatting.)
  const same = (k: Key, cell: Cell, w: string | number) => {
    if (k === 'dates') return cellDate(cell, year) === cellDate(typeof w === 'string' ? w.replace(/^'/, '') : w, year);
    if (k === 'start' || k === 'end') return cellTime(cell) === cellTime(w as string);
    if (k === 'month') return true;   // follows the date; not worth rewriting
    if (k === 'hours') return Math.abs(Number(cell) - Number(w)) < 0.01;
    return norm(cell) === norm(String(w).replace(/^'/, ''));
  };

  const prefix = `${year}-${pad(month + 1)}`;
  const rows: { r: number; date: string; start: number | null; used: boolean }[] = [];
  for (let r = header + 1; r <= last; r++) {
    const date = cellDate(values[r]?.[dc], year);
    if (date?.startsWith(prefix)) rows.push({ r, date, start: cellTime(values[r]?.[sc]), used: false });
  }

  const plan: Plan = { header, cols, width, updates: [], appends: [], template, firstNewRow: last + 1, added: [], changed: [], extra: [] };
  const live = inp.streams.filter(s => !s.cancelled).sort((a, b) => a.date.localeCompare(b.date) || a.start_min - b.start_min);
  for (const s of live) {
    const row = rows.find(x => !x.used && x.date === s.date && x.start === s.start_min);
    if (row) {
      row.used = true;
      const what: string[] = [];
      for (const k of WRITES) {
        const c = cols[k]; if (c == null || isFormula(c)) continue;
        const w = want(k, s);
        if (!same(k, values[row.r]?.[c], w)) { plan.updates.push({ row: row.r, col: c, value: w }); what.push(k); }
      }
      for (const c of [cols.brand, cols.account]) {   // fill a blank brand / account, never overwrite one
        if (c == null || isFormula(c) || !inp.brand || String(values[row.r]?.[c] ?? '').trim()) continue;
        plan.updates.push({ row: row.r, col: c, value: inp.brand }); what.push(c === cols.brand ? 'brand' : 'account');
      }
      if (what.length) plan.changed.push({ s, what });
      continue;
    }
    const out: (string | number | boolean | null)[] = Array(width).fill(null);
    for (let c = 0; c < width; c++) {
      if (isFormula(c)) continue;   // keep what the copy brings
      if (c === cols.brand || c === cols.account) { out[c] = inp.brand ?? null; continue; }
      const k = WRITES.find(x => cols[x] === c);
      out[c] = k ? want(k, s) : typeof tplVal(c) === 'boolean' ? false : '';
    }
    plan.appends.push(out); plan.added.push(s);
  }
  const cancelled = inp.streams.filter(s => s.cancelled);
  for (const x of rows.filter(x => !x.used)) {
    plan.extra.push({ date: x.date, start_min: x.start, talent: String(values[x.r]?.[cols.talent ?? -1] ?? ''),
      cancelled: cancelled.some(s => s.date === x.date && s.start_min === x.start) });
  }
  return plan;
}

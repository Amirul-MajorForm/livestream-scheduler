import ExcelJS from 'exceljs';
import { query } from './db';
import type { Rate } from './earnings';

export async function loadRates(): Promise<Rate[]> {
  return query<Rate>(`SELECT * FROM rate_cards ORDER BY lower(brand), label, period, stream_type, gmv_min NULLS FIRST, id`);
}

export type NewRate = Omit<Rate, 'id'>;

/** Cell value with formulas resolved to their cached result. */
function val(c: ExcelJS.Cell): unknown {
  const v = c.value as unknown;
  if (v && typeof v === 'object') {
    if ('result' in (v as object)) return (v as { result: unknown }).result;
    if ('richText' in (v as object)) return (v as { richText: { text: string }[] }).richText.map(t => t.text).join('');
    if (v instanceof Date) return v;
  }
  return v;
}
const str = (v: unknown) => (v == null ? '' : String(v)).trim();
const num = (v: unknown): number | null => {
  if (typeof v === 'number' && isFinite(v)) return v;
  const t = str(v).replace(/[$,%\s]/g, '');
  if (!t || t === '-' || !/^-?\d*\.?\d+$/.test(t)) return null;
  const n = Number(t);
  return str(v).includes('%') ? n / 100 : n;
};

function sheetRows(ws: ExcelJS.Worksheet) {
  const header: string[] = [];
  ws.getRow(1).eachCell({ includeEmpty: true }, (c, i) => { header[i] = str(val(c)).toLowerCase(); });
  const out: Record<string, unknown>[] = [];
  for (let r = 2; r <= ws.rowCount; r++) {
    const row = ws.getRow(r), o: Record<string, unknown> = {};
    header.forEach((h, i) => { if (h) o[h] = val(row.getCell(i)); });
    out.push(o);
  }
  return out;
}

export interface RatesImport { rates: NewRate[]; skipped: string[]; inactive: string[]; renamed: string[] }

/**
 * Picks the tab with talent rates: one named like "150726_Reference" (date ddmmyy, then _Reference)
 * with Talent Base / Talent Comms columns. The newest date wins. The older "Reference" tab holds
 * the full rates before the agency share, so it's no longer used.
 */
export function pickRatesTab(names: string[]): string | null {
  const dated = names.map(n => ({ n, m: n.trim().match(/^(\d{2})(\d{2})(\d{2})[ _-]*reference$/i) }))
    .filter(x => x.m).map(x => ({ n: x.n, key: `${x.m![3]}${x.m![2]}${x.m![1]}` }))
    .sort((a, b) => b.key.localeCompare(a.key));
  return dated[0]?.n ?? null;
}

/**
 * Reads the Master Availability Sheet's rate tabs: the talent rates tab (e.g. "150726_Reference":
 * one row per brand / version / period / tier, with what the talent is paid) and "Version" (which
 * version applies from when). Versions that don't appear in the Version tab come in switched off.
 */
/**
 * mode 'talent' (default): what hosts are paid (Talent Base / Talent Comms), from the Master Availability Sheet.
 * mode 'client': what clients are charged (Total Base / Total Comms), from the revenue sheet; its
 * Exception rows hold the TikTok % under Total Base and the Shopee % under Total Comms. No Version tab needed.
 */
export async function readRatesWorkbook(buf: ArrayBuffer, appBrands: string[] = [], mode: 'talent' | 'client' = 'talent'): Promise<RatesImport & { tab: string }> {
  const client = mode === 'client';
  // Store rates under the app's own brand names ("Shiseido Professional" -> "Shiseido") so streams match.
  const { matchBrand } = await import('./preplannedFile');
  const brandList = appBrands.map(name => ({ name }));
  const renamed = new Set<string>();
  const appName = (x: string) => {
    const name = matchBrand(x, brandList).brand?.name ?? x;
    if (name !== x) renamed.add(`${x} \u2192 ${name}`);
    return name;
  };
  const wb = new ExcelJS.Workbook();
  await wb.xlsx.load(buf);
  const tab = pickRatesTab(wb.worksheets.map(w => w.name));
  const refWs = tab ? wb.worksheets.find(w => w.name === tab) : undefined;
  if (!refWs) throw new Error(client ? 'No rates tab found (named like "150726_Reference"). Download the whole revenue sheet as Excel (.xlsx) and upload that.' : 'No talent rates tab found (named like "150726_Reference"). Download the whole Master Availability Sheet as Excel (.xlsx) and upload that.');
  const verWs = wb.worksheets.find(w => w.name.trim().toLowerCase() === 'version');
  if (!verWs && !client) throw new Error('This file has no "Version" tab, which says from when each rate version applies. Upload the whole Master Availability Sheet.');

  const dates = new Map<string, { from: string | null; to: string | null }>();
  if (verWs) {
    for (const v of sheetRows(verWs)) {
      const brand = str(v['brand']), label = str(v['version']);
      if (!brand || !label) continue;
      const k = brand.toLowerCase() + '|' + label;
      const from = v['start date'] instanceof Date ? (v['start date'] as Date).toISOString().slice(0, 10) : null;
      const to = v['end date'] instanceof Date ? (v['end date'] as Date).toISOString().slice(0, 10) : null;
      const cur = dates.get(k);
      dates.set(k, cur
        ? { from: cur.from && from ? (from < cur.from ? from : cur.from) : null, to: cur.to && to ? (to > cur.to ? to : cur.to) : null }
        : { from, to });
    }
  }

  const rates: NewRate[] = [], skipped: string[] = [], inactive = new Set<string>();
  for (const r of sheetRows(refWs)) {
    const brand = str(r['brand']), label = str(r['version']);
    if (!brand || !label) continue;
    // Talent Base and Talent Comms are what the host is paid (no agency share to take off).
    const platform = str(r['platform']).toLowerCase();
    const split = platform === 'exception';
    const total = num(r[client ? 'total comms' : 'talent comms']), base = num(r[client ? 'total base' : 'talent base']);
    const tt = client ? (split ? base : null) : num(r['tiktok comms']), sp = client ? (split ? total : null) : num(r['shopee comms']);
    if (split ? tt == null && sp == null : total == null && base == null) {
      skipped.push(`${brand} ${label}: no usable numbers (${str(r[client ? 'total comms' : 'talent comms']) || 'blank'})`);
      continue;
    }
    const periodRaw = str(r['period']).toLowerCase();
    const tier = str(r['tier']);
    const d = dates.get(brand.toLowerCase() + '|' + label);
    if (!d && !client) inactive.add(`${appName(brand)} ${label}`);
    // The sheet says single (either platform), dual (both at once) or exception (any): one row per platform here.
    const types: NewRate['stream_type'][] = platform === 'dual' ? ['dual'] : platform === 'tiktok' ? ['tiktok'] : platform === 'shopee' ? ['shopee']
      : platform === 'single' ? ['tiktok', 'shopee'] : ['tiktok', 'shopee', 'dual'];
    for (const stream_type of types) rates.push({
      brand: appName(brand), label,
      account: str(r['account']) || 'Brand',
      period: periodRaw === 'bau' ? 'BAU' : periodRaw === 'mega' ? 'Mega' : 'All',
      stream_type,
      method: split ? 'split' : 'base_comms',
      tier: tier && tier.toUpperCase() !== 'NA' ? tier : '',
      gmv_min: num(r['lower gmv / hour']),
      gmv_max: num(r['upper gmv / hour']),
      base_per_hour: split ? 0 : base ?? 0,
      total_comms: split ? 0 : total ?? 0,
      tiktok_comms: tt ?? 0,
      shopee_comms: sp ?? 0,
      agency_comms: 0, // the tab already holds the talent's share
      valid_from: d?.from ?? null,
      valid_to: d?.to ?? null,
      active: client || !!d,
      notes: '',
    });
  }
  return { rates, skipped, inactive: [...inactive], renamed: [...renamed], tab: refWs.name };
}

export async function insertRates(rates: NewRate[], replace: boolean) {
  const { tx } = await import('./db');
  await tx(async c => {
    // Replace only the brands this import has rates for; other brands (e.g. creator accounts with no talent rates in the sheet) keep theirs.
    if (replace) await c.query('DELETE FROM rate_cards WHERE lower(brand) = ANY($1::text[])', [[...new Set(rates.map(r => r.brand.toLowerCase()))]]);
    for (const r of rates) {
      await c.query(`INSERT INTO rate_cards (brand, label, account, period, stream_type, method, tier, gmv_min, gmv_max, base_per_hour,
          total_comms, tiktok_comms, shopee_comms, agency_comms, valid_from, valid_to, active, notes)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,$18)`,
        [r.brand, r.label, r.account, r.period, r.stream_type, r.method, r.tier, r.gmv_min, r.gmv_max, r.base_per_hour,
          r.total_comms, r.tiktok_comms, r.shopee_comms, r.agency_comms, r.valid_from, r.valid_to, r.active, r.notes]);
    }
  });
}

/** One rate's identity, to line up the current rates with an import. */
const rateKey = (r: NewRate) => [r.brand.toLowerCase(), r.label, r.period, r.stream_type, r.tier, r.gmv_min ?? ''].join('|');
const pct = (x: number) => `${+(Number(x) * 100).toFixed(2)}%`;
const money = (x: number) => `$${+Number(x).toFixed(2)}`;
export function describeRate(r: NewRate) {
  const amt = r.method === 'split' ? `TikTok ${pct(r.tiktok_comms)}, Shopee ${pct(r.shopee_comms)}` : `${money(r.base_per_hour)}/h + ${pct(r.total_comms)}`;
  return amt + (r.active ? '' : ' (off)');
}
export const rateName = (r: NewRate) =>
  `${r.brand} ${r.label} ${r.period} ${r.stream_type === 'dual' ? 'Both' : r.stream_type === 'tiktok' ? 'TikTok' : r.stream_type === 'shopee' ? 'Shopee' : 'Any'}${r.tier ? ' ' + r.tier : ''}`;

/** What replacing the current rates with an import would change, in words. */
export function diffRates(current: NewRate[], incoming: NewRate[]) {
  const cur = new Map(current.map(r => [rateKey(r), r]));
  const inc = new Map(incoming.map(r => [rateKey(r), r]));
  const changed: string[] = [], added: string[] = [], dropped: string[] = [];
  for (const [k, r] of inc) {
    const c = cur.get(k);
    if (!c) { added.push(`${rateName(r)}: ${describeRate(r)}`); continue; }
    const same = Number(c.base_per_hour) === Number(r.base_per_hour) && Number(c.total_comms) === Number(r.total_comms)
      && Number(c.tiktok_comms) === Number(r.tiktok_comms) && Number(c.shopee_comms) === Number(r.shopee_comms) && !!c.active === !!r.active;
    if (!same) changed.push(`${rateName(r)}: ${describeRate(c)} \u2192 ${describeRate(r)}`);
  }
  const brands = new Set(incoming.map(r => r.brand.toLowerCase()));
  for (const [k, c] of cur) if (!inc.has(k) && brands.has(c.brand.toLowerCase())) dropped.push(`${rateName(c)}: ${describeRate(c)}`);
  return { changed, added, dropped, same: incoming.length - changed.length - added.length };
}

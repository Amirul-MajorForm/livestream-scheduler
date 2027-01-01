/**
 * Talent fee calculation, ported from the Master Availability Sheet's "Tier", "GMV / Hour" and
 * "Talent Fee" formulas (rates from its Reference tab). Pure functions: used on the server and,
 * for live previews while typing, in the browser.
 *
 *   Pick the rate: same brand, period (BAU / Mega, or a rate for All), type by platform, valid on
 *   the stream's date. A TikTok rate covers TikTok streams, a Shopee rate Shopee streams, and a
 *   Both rate covers every stream (TikTok, Shopee, or TikTok & Shopee at once). The most specific
 *   match wins (period first, then a TikTok / Shopee rate over Both), then the latest start date.
 *   GMV / hour = total GMV / (hours x 2 for a TikTok & Shopee stream on a Both rate, else hours).
 *   Tier: the first tier whose upper bound is at or above GMV / hour (no tiers = the single row).
 *   Fee:   base + comms: (base per hour x hours + total comms x total GMV) x (1 - agency comms)
 *          split comms:  (TikTok comms x TikTok GMV + Shopee comms x Shopee GMV) x (1 - agency comms)
 */

export interface Rate {
  id: number;
  brand: string;
  label: string;
  account: string;
  period: 'BAU' | 'Mega' | 'All';
  stream_type: 'tiktok' | 'shopee' | 'dual' | 'any'; // 'any': older rates only
  method: 'base_comms' | 'split';
  tier: string;
  gmv_min: number | null;
  gmv_max: number | null;
  base_per_hour: number;
  total_comms: number;
  tiktok_comms: number;
  shopee_comms: number;
  agency_comms: number;
  valid_from: string | null;
  valid_to: string | null;
  active: boolean;
  notes: string;
}

export interface SaleInput {
  date: string;          // YYYY-MM-DD
  start_min: number;
  end_min: number;
  brand: string;
  period: string;        // BAU / MEGA / Mega
  platform: string;
  tiktok_gmv: number | null;
  shopee_gmv: number | null;
}

export interface FeeResult {
  rate: Rate | null;     // the tier row used
  hours: number;
  totalGmv: number;
  gmvPerHour: number | null;
  gross: number | null;  // before the agency share
  agency: number | null;
  fee: number | null;    // talent fee
  reason?: string;       // why there's no fee
  recorded?: boolean;    // fee as recorded in the imported sheet
  exception?: string;    // a fee keyed in by hand for this stream: its reason ('' if none given)
}

export const streamTypeOf = (platform: string): 'tiktok' | 'shopee' | 'dual' => {
  const p = platform.toLowerCase();
  return p.includes('tiktok') && p.includes('shopee') ? 'dual' : p.includes('shopee') ? 'shopee' : 'tiktok';
};
const normPeriod = (p: string) => (p.toUpperCase() === 'MEGA' ? 'Mega' : p.toUpperCase() === 'BAU' ? 'BAU' : 'All');
const key = (r: Rate) => `${r.label}|${r.period}|${r.stream_type}|${r.valid_from || ''}`;

/** All tier rows of the rate that applies to this stream (GMV not needed yet), or [] if none. */
export function rateGroupFor(rates: Rate[], s: Pick<SaleInput, 'date' | 'brand' | 'period' | 'platform'>): Rate[] {
  const brand = s.brand.trim().toLowerCase(), period = normPeriod(s.period), type = streamTypeOf(s.platform);
  const ok = rates.filter(r => r.active && r.brand.trim().toLowerCase() === brand
    && (r.period === period || r.period === 'All')
    && (r.stream_type === type || r.stream_type === 'dual' || r.stream_type === 'any')
    && (!r.valid_from || r.valid_from <= s.date) && (!r.valid_to || r.valid_to >= s.date));
  if (!ok.length) return [];
  const score = (r: Rate) => (r.period === period ? 2 : 0) + (r.stream_type === type ? 1 : 0);
  const best = [...ok].sort((a, b) =>
    score(b) - score(a)
    || (b.valid_from || '').localeCompare(a.valid_from || '')
    || b.label.localeCompare(a.label, undefined, { numeric: true })
    || b.id - a.id)[0];
  return ok.filter(r => key(r) === key(best));
}

export function pickTier(group: Rate[], gmvPerHour: number): Rate | null {
  if (!group.length) return null;
  const tiers = [...group].sort((a, b) => (a.gmv_min ?? -Infinity) - (b.gmv_min ?? -Infinity));
  return tiers.find(t => t.gmv_max == null || gmvPerHour <= t.gmv_max) || tiers[tiers.length - 1];
}

const round2 = (x: number) => Math.round(x * 100) / 100;

/**
 * The rate for a stream, honouring a version recorded for it (imported from the sheet): that
 * version's rows are used whatever their dates; otherwise the normal date-based choice.
 */
export function rateGroupWithLabel(rates: Rate[], s: Pick<SaleInput, 'date' | 'brand' | 'period' | 'platform'>, label: string): Rate[] {
  if (label) {
    const g = rateGroupFor(rates.filter(r => r.label === label).map(r => ({ ...r, valid_from: null, valid_to: null, active: true })), s);
    if (g.length) return g;
  }
  return rateGroupFor(rates, s);
}

/**
 * Whether Payment rates can work out this stream's fee: the brand has rates that had started by the
 * stream's date, and one fits it. When they can, the fee always comes from the rates; a fee recorded
 * from the sheet is only used for streams the rates don't cover (before they start, or no rate fits).
 */
export function ratesCover(rates: Rate[], s: Pick<SaleInput, 'date' | 'brand' | 'period' | 'platform'>, label: string): boolean {
  const date = String(s.date).slice(0, 10);
  const pool = (label && rates.some(r => r.label === label) ? rates.filter(r => r.label === label) : rates).map(r => ({ ...r, active: true }));
  // A rate with no dates at all (an old version kept for reference) doesn't count as covering a date.
  return rateGroupFor(pool.filter(r => r.valid_from || r.valid_to), { ...s, date }).length > 0;
}

/** Use the sheet's recorded fee (or its blank fee) in place of the calculated one (agency share follows the rate's %). */
export function withRecordedFee(res: FeeResult, recordedFee: number | null, blank = false): FeeResult {
  if (blank) return { ...res, fee: null, agency: null, gross: null, recorded: true, reason: 'No fee in the sheet' };
  if (recordedFee == null) return res;
  const a = res.rate?.agency_comms;
  return { ...res, fee: recordedFee, agency: a != null && a < 1 ? round2(recordedFee * a / (1 - a)) : null,
    gross: a != null && a < 1 ? round2(recordedFee / (1 - a)) : null, recorded: true, reason: undefined };
}

/** A fee keyed in by hand for one stream: it replaces whatever the rates or the sheet say. */
export function withException(res: FeeResult, fee: number | null, note = ''): FeeResult {
  if (fee == null) return res;
  return { ...res, fee, agency: null, gross: null, recorded: false, exception: note, reason: undefined };
}

export function computeFee(group: Rate[], s: SaleInput): FeeResult {
  const hours = Math.max(0, s.end_min - s.start_min) / 60;
  const tt = s.tiktok_gmv ?? 0, sp = s.shopee_gmv ?? 0, totalGmv = tt + sp;
  if (!group.length) return { rate: null, hours, totalGmv, gmvPerHour: null, gross: null, agency: null, fee: null, reason: 'No rate for this brand, period and platform on this date' };
  const divisor = hours * (group[0].stream_type === 'dual' && streamTypeOf(s.platform) === 'dual' ? 2 : 1);
  const gmvPerHour = divisor ? totalGmv / divisor : 0;
  const rate = pickTier(group, gmvPerHour)!;
  const gross = rate.method === 'split'
    ? rate.tiktok_comms * tt + rate.shopee_comms * sp
    : rate.base_per_hour * hours + rate.total_comms * totalGmv;
  const fee = gross * (1 - rate.agency_comms);
  return { rate, hours, totalGmv, gmvPerHour: round2(gmvPerHour), gross: round2(gross), agency: round2(gross - fee), fee: round2(fee) };
}

/**
 * How a talent fee was worked out, in plain lines for a host (no agency or client figures).
 * `share` is the host's part of a shared stream (1 = all of it).
 */
export function explainFee(res: FeeResult, s: Pick<SaleInput, 'tiktok_gmv' | 'shopee_gmv'>, share = 1, coHosts: string[] = []): string[] {
  if (res.fee == null) return [];
  const out: string[] = [];
  const m = (x: number) => money(Math.round(x * 100) / 100);
  if (res.exception != null) {
    out.push(`Agreed fee for this stream: ${m(res.fee)}`);
    if (res.exception && res.exception !== 'Typed in the sheet') out.push(res.exception);
  } else if (res.recorded) {
    out.push(`Fee as recorded for this stream: ${m(res.fee)}`);
  } else if (res.rate) {
    const r = res.rate;
    out.push(`${r.label || 'Rate'}${r.tier ? ' · ' + r.tier : ''} (${r.period === 'All' ? 'BAU & Mega' : r.period})`);
    if (r.tier && res.gmvPerHour != null) out.push(`GMV per hour ${m(res.gmvPerHour)} sets the tier`);
    if (r.method === 'split') {
      const tt = s.tiktok_gmv ?? 0, sp = s.shopee_gmv ?? 0;
      if (r.tiktok_comms) out.push(`${pctLabel(r.tiktok_comms)} of TikTok GMV ${m(tt)} = ${m(r.tiktok_comms * tt)}`);
      if (r.shopee_comms) out.push(`${pctLabel(r.shopee_comms)} of Shopee GMV ${m(sp)} = ${m(r.shopee_comms * sp)}`);
    } else {
      if (r.base_per_hour) out.push(`${m(r.base_per_hour)}/h × ${Math.round(res.hours * 100) / 100} h = ${m(r.base_per_hour * res.hours)}`);
      if (r.total_comms) out.push(`${r.base_per_hour ? '+ ' : ''}${pctLabel(r.total_comms)} of GMV ${m(res.totalGmv)} = ${m(r.total_comms * res.totalGmv)}`);
    }
    if (r.agency_comms) out.push(`less ${pctLabel(r.agency_comms)} agency share`);
    out.push(`= ${m(res.fee)}`);
  }
  if (share < 1) out.push(`Shared with ${coHosts.join(', ') || 'another host'}: your ${share === 0.5 ? 'half' : 'share'} is ${m(res.fee * share)}`);
  return out;
}

export const money = (x: number | null | undefined) =>
  x == null ? '—' : (Math.round(x * 100) < 0 ? '-$' : '$') + Math.abs(x).toLocaleString('en-SG', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
export const pctLabel = (x: number) => `${Math.round(x * 10000) / 100}%`;

/** "Esther, Naomi" -> ['Esther', 'Naomi']: a stream with several hosts, whose fee is shared equally. */
export const splitHosts = (name: string) => (name || '').split(/\s*(?:,|&|\/|\+|\band\b)\s*/i).map(x => x.trim()).filter(Boolean);

export const PAY_STATUSES = ['', 'Invoice Pending', 'Invoice Sent', 'Paid to Host, Pending Payment From Brand', 'Paid'] as const;

const dShort = (iso: string) => new Date(iso + 'T00:00:00Z').toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: '2-digit', timeZone: 'UTC' });

/** Why no rate applies to this stream, in plain words, so "No rate" says what to fix. */
export function whyNoRate(rates: Rate[], s: Pick<SaleInput, 'date' | 'brand' | 'period' | 'platform'>): string {
  const brand = s.brand.trim().toLowerCase(), period = normPeriod(s.period), type = streamTypeOf(s.platform);
  const own = rates.filter(r => r.brand.trim().toLowerCase() === brand);
  if (!own.length) return `${s.brand} has no payment rates yet. Add one under Payment rates.`;
  const fits = own.filter(r => (r.period === period || r.period === 'All') && (r.stream_type === type || r.stream_type === 'dual' || r.stream_type === 'any'));
  const typeLabel = type === 'dual' ? 'TikTok & Shopee' : type === 'shopee' ? 'Shopee' : 'TikTok';
  if (!fits.length) return `${s.brand} has no ${period === 'All' ? '' : period + ' '}rate for ${typeLabel}${type === 'dual' ? ' (needs a Both rate)' : ''}. Add one under Payment rates.`;
  const on = fits.filter(r => r.active);
  if (!on.length) return `The matching ${s.brand} rates (${[...new Set(fits.map(r => r.label))].join(', ')}) are switched off. Turn one on under Payment rates.`;
  const spans = [...new Set(on.map(r => `${r.label}: ${r.valid_from ? dShort(r.valid_from) : 'any date'} to ${r.valid_to ? dShort(r.valid_to) : 'no end'}`))];
  return `No ${s.brand} rate covers ${dShort(s.date)}. Its rates run:\n${spans.join('\n')}\nAdd a newer version, or extend "Valid to", under Payment rates.`;
}

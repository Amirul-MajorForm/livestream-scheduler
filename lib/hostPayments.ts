import { query } from './db';
import { loadRates } from './rates';
import { loadMonthSales, hasSales } from './salesData';
import { splitHosts } from './earnings';
import type { MonthRow } from './data';

/** Payment statuses that mean the host has been paid. */
export const PAID_STATUSES = new Set(['paid', 'paid to host, pending payment from brand']);

/** One host's share of one stream. A stream with two hosts gives each half the GMV and fee. */
export interface PayLine {
  host: string;
  brand: string;
  date: string;
  start_min: number;
  end_min: number;
  platform: string;
  period: string;
  hours: number;
  coHosts: string[];
  gmv: number | null;        // this host's share
  fee: number | null;        // this host's share of the talent fee
  state: 'paid' | 'due' | 'awaiting' | 'nofee';
  //  paid: marked paid; due: fee worked out, not paid yet; awaiting: stream has happened, sales not entered; nofee: no rate / no fee
  payStatus: string;
  exception: string | null;  // reason, when the fee was keyed in by hand
  rateLabel: string;
  streamId: number | null;   // the published stream (null = sales left over from a stream since moved)
  /** The stream's own key fields, to update its payment status. */
  key: { date: string; start_min: number; brand: string; platform: string; host_name: string };
}

export interface PayTotals { streams: number; hours: number; gmv: number; fee: number; paid: number; due: number; awaiting: number; nofee: number }
export const emptyTotals = (): PayTotals => ({ streams: 0, hours: 0, gmv: 0, fee: 0, paid: 0, due: 0, awaiting: 0, nofee: 0 });
export function addLine(t: PayTotals, l: PayLine) {
  t.streams++; t.hours += l.hours; t.gmv += l.gmv ?? 0;
  if (l.fee != null) { t.fee += l.fee; if (l.state === 'paid') t.paid += l.fee; else t.due += l.fee; }
  if (l.state === 'awaiting') t.awaiting++;
  if (l.state === 'nofee') t.nofee++;
}

const r2 = (x: number) => Math.round(x * 100) / 100;

/** Months with a published schedule, newest first. */
export async function paymentMonths(): Promise<MonthRow[]> {
  return query<MonthRow>('SELECT * FROM months WHERE published_run_id IS NOT NULL ORDER BY year DESC, month DESC');
}

/** Every host's share of every stream in the month that has happened (or has sales entered). */
export async function loadPayLines(m: MonthRow, today: string): Promise<PayLine[]> {
  if (!m.published_run_id) return [];
  const { rows, orphans } = await loadMonthSales(m.id, m.published_run_id, await loadRates());
  const out: PayLine[] = [];
  for (const r of [...rows.filter(r => r.status !== 'cancelled' || hasSales(r)), ...orphans.filter(hasSales)]) {
    const entered = hasSales(r);
    if (!entered && r.date > today) continue;              // hasn't happened yet
    const hosts = splitHosts(r.host_name);
    const list = hosts.length ? hosts : ['No host'];
    const share = 1 / list.length;
    const gmv = r.tiktok_gmv != null || r.shopee_gmv != null ? ((r.tiktok_gmv ?? 0) + (r.shopee_gmv ?? 0)) * share : null;
    const fee = entered && r.result.fee != null ? r2(r.result.fee * share) : null;
    const state: PayLine['state'] = !entered ? 'awaiting' : fee == null ? 'nofee' : PAID_STATUSES.has(r.pay_status.toLowerCase()) ? 'paid' : 'due';
    for (const h of list) out.push({
      host: h, brand: r.brand, date: r.date, start_min: r.start_min, end_min: r.end_min, platform: r.platform, period: r.period,
      hours: ((r.end_min - r.start_min) / 60) * share, coHosts: list.filter(x => x !== h), gmv: gmv == null ? null : r2(gmv), fee, state,
      payStatus: r.pay_status, exception: r.result.exception ?? null, rateLabel: r.result.rate?.label || r.rate_label || '',
      streamId: r.streamId,
      key: { date: r.date, start_min: r.start_min, brand: r.brand, platform: r.platform, host_name: r.host_name || '' },
    });
  }
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.start_min - b.start_min);
}

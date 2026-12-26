import { query } from './db';
import { loadRates } from './rates';
import { rateGroupWithLabel, computeFee, withRecordedFee, withException, ratesCover, type Rate, type FeeResult } from './earnings';

export interface SaleRow {
  streamId: number | null;   // null = sales for a stream that's no longer in the published schedule
  saleId: number | null;
  date: string;
  start_min: number;
  end_min: number;
  host_id: number | null;
  host_name: string;
  brand: string;
  period: string;
  sale?: string;              // Mega sale name (scheduled streams)
  platform: string;
  status: string;            // tentative / confirmed (schedule)
  tiktok_gmv: number | null;
  shopee_gmv: number | null;
  pay_status: string;
  notes: string;
  rate_label: string;        // version recorded by the sheet import ('' = choose by date)
  tier_recorded: string;
  recorded_fee: number | null;
  fee_blank: boolean;        // the sheet had sales but no fee
  fee_exception: number | null;  // fee keyed in by hand: beats the rates
  fee_exception_note: string;
  group: Rate[];
  result: FeeResult;
}

const keyOf = (x: { date: string; start_min: number; brand: string; platform: string; host_name: string | null }) =>
  [x.date, x.start_min, x.brand, x.platform, x.host_name || ''].join('|');

/** Every published stream of the month with its entered sales and worked-out fee, plus orphaned sales entries. */
export async function loadMonthSales(monthId: number, runId: number | null, ratesIn?: Rate[]) {
  const [streams, sales, rates] = await Promise.all([
    runId ? query(`SELECT id, date, start_min, end_min, host_id, host_name, brand, period, sale, platform, status
      FROM scheduled_streams WHERE run_id = $1 ORDER BY date, start_min, brand`, [runId]) : Promise.resolve([]),
    query('SELECT * FROM stream_sales WHERE month_id = $1', [monthId]),
    ratesIn ? Promise.resolve(ratesIn) : loadRates(),
  ]);
  const salesByKey = new Map(sales.map(s => [keyOf(s as never), s]));
  const used = new Set<string>();
  // A cancelled stream only shows here if sales were somehow entered for it.
  const rows: SaleRow[] = streams.filter(st => st.status !== 'cancelled' || salesByKey.has(keyOf(st as never))).map(st => {
    const k = keyOf(st as never);
    const sale = salesByKey.get(k);
    if (sale) used.add(k);
    return build(rates, { streamId: st.id, saleId: sale?.id ?? null, date: st.date, start_min: st.start_min, end_min: st.end_min,
      host_id: st.host_id ?? null, host_name: st.host_name || '', brand: st.brand, period: st.period, sale: st.sale || '', platform: st.platform, status: st.status,
      tiktok_gmv: sale?.tiktok_gmv ?? null, shopee_gmv: sale?.shopee_gmv ?? null, pay_status: sale?.pay_status ?? '', notes: sale?.notes ?? '',
      rate_label: sale?.rate_label ?? '', tier_recorded: sale?.tier ?? '', recorded_fee: sale?.recorded_fee ?? null, fee_blank: !!sale?.fee_blank,
      fee_exception: sale?.fee_exception == null ? null : Number(sale.fee_exception), fee_exception_note: sale?.fee_exception_note ?? '' });
  });
  const orphans: SaleRow[] = sales.filter(s => !used.has(keyOf(s as never))).map(s => build(rates, {
    streamId: null, saleId: s.id, date: s.date, start_min: s.start_min, end_min: s.end_min, host_id: null, host_name: s.host_name, brand: s.brand,
    period: s.period, platform: s.platform, status: '', tiktok_gmv: s.tiktok_gmv, shopee_gmv: s.shopee_gmv, pay_status: s.pay_status, notes: s.notes,
    rate_label: s.rate_label, tier_recorded: s.tier, recorded_fee: s.recorded_fee, fee_blank: !!s.fee_blank,
    fee_exception: s.fee_exception == null ? null : Number(s.fee_exception), fee_exception_note: s.fee_exception_note ?? '',
  })).sort((a, b) => a.date.localeCompare(b.date) || a.start_min - b.start_min);
  return { rows, orphans, rates };
}

function build(rates: Rate[], r: Omit<SaleRow, 'group' | 'result'>): SaleRow {
  // Payment rates decide the fee wherever they cover the stream; the sheet's fee is only a fallback.
  if ((r.recorded_fee != null || r.fee_blank) && ratesCover(rates, r, r.rate_label)) r = { ...r, recorded_fee: null, fee_blank: false };
  const group = rateGroupWithLabel(rates, r, r.rate_label);
  return { ...r, group, result: withException(withRecordedFee(computeFee(group, r), r.recorded_fee, r.fee_blank), r.fee_exception, r.fee_exception_note) };
}

export const hasSales = (r: Pick<SaleRow, 'tiktok_gmv' | 'shopee_gmv' | 'recorded_fee'> & { fee_exception?: number | null }) =>
  r.tiktok_gmv != null || r.shopee_gmv != null || r.recorded_fee != null || r.fee_exception != null;
/** Has sales but no fee because no rate matches (not counting rows the sheet deliberately left without a fee). */
export const missingRate = (r: SaleRow) => hasSales(r) && r.result.fee == null && !r.result.recorded;

import { rateGroupWithLabel, computeFee, streamTypeOf, type Rate } from './earnings';

/** A client rate row (client_rates), shaped like a talent Rate so the same matching applies. */
export type ClientRate = Omit<Rate, 'agency_comms' | 'valid_from' | 'valid_to' | 'active' | 'notes'>;
export const asRate = (r: ClientRate): Rate => ({ ...r, base_per_hour: Number(r.base_per_hour), total_comms: Number(r.total_comms),
  tiktok_comms: Number(r.tiktok_comms), shopee_comms: Number(r.shopee_comms), gmv_min: r.gmv_min == null ? null : Number(r.gmv_min),
  gmv_max: r.gmv_max == null ? null : Number(r.gmv_max), agency_comms: 0, valid_from: null, valid_to: null, active: true, notes: '' });

export interface RevStream { date: string; start_min: number; end_min: number; brand: string; period: string; platformText: string; tt: number; sp: number }

/**
 * What the client is charged for a stream, as the revenue sheet works it out:
 * Total Base x hours (x2 for a stream on both platforms under a Dual rate) + Total Comms x GMV;
 * Exception rates charge their TikTok % on TikTok GMV and their Shopee % on Shopee GMV.
 * Uses the same rate version (label) as the stream's talent fee, so both sides line up.
 */
export function clientCharge(rates: Rate[], s: RevStream, label: string): { revenue: number | null; label: string } {
  const sale = { date: s.date, start_min: s.start_min, end_min: s.end_min, brand: s.brand, period: s.period, platform: s.platformText, tiktok_gmv: s.tt, shopee_gmv: s.sp };
  const group = rateGroupWithLabel(rates, sale, label);
  if (!group.length) return { revenue: null, label: '' };
  const r = computeFee(group, sale);
  if (r.gross == null || !r.rate) return { revenue: null, label: '' };
  const dualBoth = r.rate.stream_type === 'dual' && streamTypeOf(s.platformText) === 'dual' && r.rate.method !== 'split';
  return { revenue: Math.round((r.gross + (dualBoth ? r.rate.base_per_hour * r.hours : 0)) * 100) / 100, label: r.rate.label };
}

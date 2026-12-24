import { test } from 'node:test';
import assert from 'node:assert/strict';
import { clientCharge, asRate } from '../lib/revenue';

const base = { account: 'Brand', tier: '', gmv_min: null, gmv_max: null, tiktok_comms: 0, shopee_comms: 0 };
const rates = [
  { id: 1, brand: 'BrandA', label: 'V1', period: 'BAU', stream_type: 'tiktok', method: 'base_comms', base_per_hour: 20, total_comms: 0.05, ...base },
  { id: 2, brand: 'BrandA', label: 'V1', period: 'BAU', stream_type: 'dual', method: 'base_comms', base_per_hour: 20, total_comms: 0.05, ...base },
  { id: 3, brand: 'BrandB', label: 'V1', period: 'All', stream_type: 'dual', method: 'split', base_per_hour: 0, total_comms: 0, ...base, tiktok_comms: 0.2, shopee_comms: 0.1 },
].map(r => asRate(r as never));
const s = (o: object) => ({ date: '2027-01-05', start_min: 1200, end_min: 1320, brand: 'BrandA', period: 'BAU', platformText: 'TikTok', tt: 1000, sp: 0, ...o });

test('client charge: base per hour plus commission on GMV', () => {
  assert.equal(clientCharge(rates, s({}), 'V1').revenue, 2 * 20 + 50);
});
test('client charge: a stream on both platforms under a Dual rate pays the base twice', () => {
  assert.equal(clientCharge(rates, s({ platformText: 'TikTok & Shopee', sp: 500 }), 'V1').revenue, 2 * 20 * 2 + 75);
});
test('client charge: Exception rates charge TikTok and Shopee GMV separately', () => {
  assert.equal(clientCharge(rates, s({ brand: 'BrandB', platformText: 'TikTok & Shopee', tt: 1000, sp: 400 }), 'V1').revenue, 200 + 40);
});
test('client charge: no rate for the brand gives no revenue', () => {
  assert.equal(clientCharge(rates, s({ brand: 'Nobody' }), 'V1').revenue, null);
});

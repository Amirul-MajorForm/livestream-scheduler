import test from 'node:test';
import assert from 'node:assert/strict';
import { brandStats, brandHours, countedHours, platformCount } from '../lib/brandStats';

const s = (platform: string, start = 960, end = 1080, extra: Record<string, string> = {}) =>
  ({ brand: 'Blackmores', period: 'BAU', sale: '', platform, start_min: start, end_min: end, host_name: 'Daphne', ...extra });

test('a stream counts its length once per platform', () => {
  assert.equal(platformCount('TikTok'), 1);
  assert.equal(platformCount('TikTok & Shopee'), 2);
  assert.equal(countedHours(s('TikTok')), 2);
  assert.equal(countedHours(s('TikTok & Shopee')), 4);
  assert.equal(countedHours(s('Shopee', 1200, 1290)), 1.5);
});

test('commitment hours count each platform on both sides', () => {
  const sections = [{ title: 'Brand / campaign', headers: [], rows: [
    ['Blackmores', 'BAU', 'all', 'TikTok & Shopee', 3],
    ['Blackmores', 'BAU', 'all', 'TikTok', 1],
  ] }] as any;
  const [b] = brandStats(sections, [s('TikTok & Shopee'), s('TikTok & Shopee'), s('TikTok')]);
  assert.equal(b.fulfilled, 3);
  assert.equal(b.committedHours.bau, 3 * 4 + 2);
  assert.equal(b.hours.bau, 2 * 4 + 2);
  const h = brandHours(b);
  assert.equal(h.bau.short, 4); // one TikTok & Shopee session (4 h) still to place
  assert.deepEqual(b.lines.map(l => l.hoursEach), [4, 2]);
});

import { pickRatesTab, diffRates } from '../lib/rates';

test('rates come from the newest dated talent tab, not the old Reference tab', () => {
  assert.equal(pickRatesTab(['Reference', '150726_Reference', 'Version']), '150726_Reference');
  assert.equal(pickRatesTab(['150726_Reference', '010127_Reference', '311226 Reference']), '010127_Reference');
  assert.equal(pickRatesTab(['Reference', 'OLD Reference']), null);
});

test('rate diff lists changes, new rows, and drops only for imported brands', () => {
  const r = (brand: string, base: number, comms: number, label = 'V1') => ({ brand, label, account: 'Brand', period: 'BAU' as const, stream_type: 'dual' as const,
    method: 'base_comms' as const, tier: '', gmv_min: null, gmv_max: null, base_per_hour: base, total_comms: comms, tiktok_comms: 0, shopee_comms: 0,
    agency_comms: 0, valid_from: null, valid_to: null, active: true, notes: '' });
  const d = diffRates([r('Blackmores', 20, 0.1), r('Blackmores', 20, 0.1, 'Old'), r('Arsis', 0, 0.15)], [r('Blackmores', 16, 0.08), r('MOOM', 18, 0.09)]);
  assert.deepEqual(d.changed, ['Blackmores V1 BAU Both: $20/h + 10% → $16/h + 8%']);
  assert.equal(d.added.length, 1);
  assert.deepEqual(d.dropped, ['Blackmores Old BAU Both: $20/h + 10%']);
});

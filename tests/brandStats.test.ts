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

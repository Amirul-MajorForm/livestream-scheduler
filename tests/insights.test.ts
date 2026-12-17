import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, suggestMoves, type PastSale, type PlanStream } from '../lib/insightsCore';

// Made-up history: Acme sells $500/h at 20:00 and $200/h at 12:00, on every weekday.
const past: PastSale[] = [];
for (let i = 0; i < 20; i++) {
  const date = `2026-0${1 + (i % 6)}-${String(5 + (i % 20)).padStart(2, '0')}`;
  past.push({ brand: 'Acme', date, start_min: 1200, end_min: 1320, gmv: 1000 });
  past.push({ brand: 'Acme', date, start_min: 720, end_min: 840, gmv: 400 });
}
const history = buildHistory(past);
const rules = { sameBrandDifferentPlatformOk: true, maxStreamsPerHostPerDay: 2, fridayBau: 'allow' as const, lateFemale: 'allow' as const, brandsApart: [] as [string, string][] };
const S = (o: Partial<PlanStream>): PlanStream => ({
  id: 1, date: '2027-01-06', start_min: 720, end_min: 840, brand: 'Acme', platform: 'TikTok', host_id: 1, host_name: 'Ann',
  room: 'Room A', status: 'tentative', period: 'BAU', fixed: false, ...o,
});
const base = {
  history, rules, hosts: new Map([[1, { id: 1, gender: 'female', allowedRooms: null }], [2, { id: 2, gender: 'male', allowedRooms: null }]]),
  rooms: [{ name: 'Room A', status: 'available' }], saleDays: new Set<string>(), dates: ['2027-01-06'], today: '2027-01-01',
  available: () => true,
};

test('suggests moving a midday stream to the stronger evening slot on the same day', () => {
  const out = suggestMoves({ ...base, streams: [S({})] });
  assert.equal(out.length, 1);
  assert.equal(out[0].to.start_min, 1200);
  assert.equal(out[0].kind, 'time');
  assert.equal(Math.round(out[0].gain), 600); // ($500 - $200) x 2 h
  assert.equal(out[0].confidence, 'high');
});

test('never moves confirmed, pre-planned, Mega or past streams', () => {
  for (const o of [{ status: 'confirmed' }, { fixed: true }, { period: 'MEGA' }, { date: '2026-12-30' }]) {
    assert.equal(suggestMoves({ ...base, dates: ['2026-12-30', '2027-01-06'], streams: [S(o)] }).length, 0, JSON.stringify(o));
  }
});

test('respects host availability, room clashes and sale days', () => {
  assert.equal(suggestMoves({ ...base, streams: [S({})], available: (_h, _d, start) => start < 1200 }).length, 0);
  // Another host already has the only room at 20:00.
  assert.equal(suggestMoves({ ...base, streams: [S({}), S({ id: 2, host_id: 2, host_name: 'Bob', brand: 'Other', start_min: 1200, end_min: 1320 })] }).length, 0);
  assert.equal(suggestMoves({ ...base, streams: [S({})], saleDays: new Set(['2027-01-06']) }).length, 0);
});

test('respects the late-slot rule for female hosts and keeps two suggestions from colliding', () => {
  assert.equal(suggestMoves({ ...base, rules: { ...rules, lateFemale: 'never' }, streams: [S({ start_min: 720, end_min: 840 })] })
    .every(x => x.to.end_min <= 22 * 60), true);
  // Two midday streams, one evening slot in the only room: only one gets it.
  const two = suggestMoves({ ...base, streams: [S({}), S({ id: 2, host_id: 2, host_name: 'Bob', room: '' })] });
  assert.equal(two.length, 1);
  assert.equal(two.filter(x => x.to.start_min === 1200).length, 1);
});

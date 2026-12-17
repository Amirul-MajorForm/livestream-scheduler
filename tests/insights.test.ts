import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildHistory, suggestMoves, type PastSale, type PlanStream } from '../lib/insightsCore';

// Made-up history. BAU: Acme sells $500/h at 20:00 and $200/h at 12:00, on every weekday, except Mondays
// are much stronger. Mega: $900/h at 22:00, $300/h at 12:00.
const past: PastSale[] = [];
for (let i = 0; i < 20; i++) {
  const date = `2026-0${1 + (i % 6)}-${String(6 + (i % 20)).padStart(2, '0')}`;
  past.push({ brand: 'Acme', period: 'BAU', date, start_min: 1200, end_min: 1320, gmv: 1000 });
  past.push({ brand: 'Acme', period: 'BAU', date, start_min: 720, end_min: 840, gmv: 400 });
  past.push({ brand: 'Acme', period: 'MEGA', date, start_min: 1320, end_min: 1440, gmv: 1800 });
  past.push({ brand: 'Acme', period: 'MEGA', date, start_min: 720, end_min: 840, gmv: 600 });
}
// Strong Mondays (2027-01-04 is a Monday): 2026-01-05, -12, -19, 2026-02-02, -09, -16 are Mondays too.
for (const date of ['2026-01-05', '2026-01-12', '2026-01-19', '2026-02-02', '2026-02-09', '2026-02-16'])
  for (let k = 0; k < 2; k++) past.push({ brand: 'Acme', period: 'BAU', date, start_min: 1200, end_min: 1320, gmv: 4000 });
const history = buildHistory(past);
const rules = { sameBrandDifferentPlatformOk: true, maxStreamsPerHostPerDay: 2, fridayBau: 'allow' as const, lateFemale: 'allow' as const, brandsApart: [] as [string, string][] };
const S = (o: Partial<PlanStream>): PlanStream => ({
  id: 1, date: '2027-01-06', start_min: 720, end_min: 840, brand: 'Acme', platform: 'TikTok', host_id: 1, host_name: 'Ann',
  room: 'Room A', status: 'tentative', period: 'BAU', fixed: false, ...o,
});
const base = {
  history, rules, hosts: new Map([[1, { id: 1, gender: 'female', allowedRooms: null }], [2, { id: 2, gender: 'male', allowedRooms: null }]]),
  rooms: [{ name: 'Room A', status: 'available' }], saleByDate: new Map<string, string>(), dates: ['2027-01-06'], today: '2027-01-01',
  available: () => true,
};

test('suggests moving a midday stream to the stronger evening slot on the same day', () => {
  const out = suggestMoves({ ...base, streams: [S({})] });
  assert.equal(out.length, 1);
  assert.equal(out[0].to.start_min, 1200);
  assert.equal(out[0].kind, 'time');
  // Gain is the 20:00 vs 12:00 difference ($500 vs $200 an hour), scaled by the weekday, over 2 hours.
  assert.ok(out[0].gain > 0 && Math.abs(out[0].gain / 2 / out[0].gainPerHour - 1) < 1e-9);
  assert.equal(out[0].confidence, 'high');
});

test('prefers a better time on the same day over a bigger gain on another day', () => {
  const dates = ['2027-01-04', '2027-01-06']; // a Monday (stronger weekday) and the stream's own Wednesday
  const out = suggestMoves({ ...base, dates, streams: [S({})] });
  assert.equal(out[0].to.date, '2027-01-06');
  assert.equal(out[0].to.start_min, 1200);
  const monday = out[0].alternatives.find(x => x.date === '2027-01-04');
  assert.ok(monday && monday.gain > out[0].gain, 'the Monday option is bigger but still comes second');
  // With the evening taken on the same day, another day is offered instead.
  const busy = suggestMoves({ ...base, dates, available: (_h, d, start) => !(d === '2027-01-06' && start >= 1200), streams: [S({})] });
  assert.equal(busy[0].to.date, '2027-01-04');
});

test('never moves confirmed, pre-planned or past streams', () => {
  for (const o of [{ status: 'confirmed' }, { fixed: true }, { date: '2026-12-30' }]) {
    assert.equal(suggestMoves({ ...base, dates: ['2026-12-30', '2027-01-06'], streams: [S(o)] }).length, 0, JSON.stringify(o));
  }
});

test('BAU stays on BAU days, Mega stays on the sale days of its commitment', () => {
  const saleByDate = new Map([['2027-01-10', 'Payday D-1'], ['2027-01-11', 'Payday D-Day'], ['2027-01-15', 'Mid-month D-Day']]);
  const dates = ['2027-01-06', '2027-01-10', '2027-01-11', '2027-01-15'];
  // BAU on a busy evening: only BAU days are offered.
  const bau = suggestMoves({ ...base, dates, saleByDate, available: (_h, d, start) => !(d === '2027-01-06' && start >= 1200), streams: [S({})] });
  assert.ok(bau.every(x => !saleByDate.has(x.to.date)));
  // Mega on Payday D-1 at noon: moves to 22:00 the same day, using Mega history.
  const mega = suggestMoves({ ...base, dates, saleByDate, streams: [S({ date: '2027-01-10', period: 'MEGA', sale: 'Payday D-1' })] });
  assert.equal(mega[0].to.date, '2027-01-10');
  assert.equal(mega[0].to.start_min, 1320);
  assert.equal(mega[0].period, 'MEGA');
  assert.equal(Math.round(mega[0].gain), 1200); // ($900 - $300) x 2 h
  // Same-day evening busy: it may go to Payday D-Day (same commitment) but never to Mid-month or a BAU day.
  const away = suggestMoves({ ...base, dates, saleByDate, megaSalesFor: () => new Set(['Payday D-1', 'Payday D-Day']),
    available: (_h, d, start) => !(d === '2027-01-10' && start >= 1200), streams: [S({ date: '2027-01-10', period: 'MEGA', sale: 'Payday D-1' })] });
  assert.equal(away[0].to.date, '2027-01-11');
  assert.ok([away[0].to, ...away[0].alternatives].every(x => ['2027-01-10', '2027-01-11'].includes(x.date)));
});

test('respects host availability, room clashes and the late-slot rule, and keeps suggestions from colliding', () => {
  assert.equal(suggestMoves({ ...base, streams: [S({})], available: (_h, _d, start) => start < 1200 }).length, 0);
  assert.equal(suggestMoves({ ...base, streams: [S({}), S({ id: 2, host_id: 2, host_name: 'Bob', brand: 'Other', start_min: 1200, end_min: 1320 })] }).length, 0);
  const late = suggestMoves({ ...base, saleByDate: new Map([['2027-01-06', 'Sale']]), rules: { ...rules, lateFemale: 'never' },
    streams: [S({ period: 'MEGA', sale: 'Sale' })] });
  assert.ok(late.every(x => x.to.end_min <= 22 * 60));
  const two = suggestMoves({ ...base, streams: [S({}), S({ id: 2, host_id: 2, host_name: 'Bob', room: '' })] });
  assert.equal(two.length, 1);
});

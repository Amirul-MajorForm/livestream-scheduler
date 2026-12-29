import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planPush, cellDate, cellTime } from '../lib/partnerSheetPlan';

// A made-up partner tab in the same shape as a briefing sheet (not real data).
const H = ['Notes', 'Pricing Tier', 'Dates', 'Day', 'Start Time', 'End Time', 'Talent', 'Brand name', 'Account', 'Period', 'Platform', 'Status', 'TikTok GMV', 'Shopee GMV', 'Total GMV', 'Month', 'Hours', 'Live Voucher'];
const serial = (iso: string) => (Date.parse(iso + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000;
const row = (iso: string, start: number, end: number, who: string) =>
  ['ok', '', serial(iso), 'Tue', start / 1440, end / 1440, who, 'Acme', 'Brand', 'BAU', 'TikTok, Shopee', 'Paid', 10, 20, 30, serial(iso.slice(0, 8) + '01'), 2, true];
const frow = (r: number) => ['', '', '', '=TEXT(C' + r + ',"ddd")', '', '', '', '', '', '', '', '', '', '', '=M' + r + '+N' + r, '', '=(F' + r + '-E' + r + ')*24', ''];

test('reads dates and times in the forms sheets use', () => {
  assert.equal(cellDate(serial('2026-12-03'), 2026), '2026-12-03');
  assert.equal(cellDate('3 Dec', 2026), '2026-12-03');
  assert.equal(cellDate('3/12/2026', 2026), '2026-12-03');
  assert.equal(cellTime(20 / 24), 1200);
  assert.equal(cellTime('19:00'), 1140);
});

test('updates changed rows, adds new ones, leaves partner columns and formulas alone, reports extras', () => {
  const values = [H, row('2026-11-28', 1200, 1320, 'Old'), row('2026-12-01', 1200, 1320, 'Ann'), row('2026-12-03', 720, 840, 'Bo'), row('2026-12-05', 600, 720, 'Cy')];
  const formulas = values.map((_, i) => i === 0 ? H : frow(i + 1));
  const p = planPush({ values, formulas, year: 2026, month: 11, brand: 'Acme', streams: [
    { date: '2026-12-01', start_min: 1200, end_min: 1320, host_name: 'Ann', period: 'BAU', platform: 'TikTok & Shopee' },  // unchanged
    { date: '2026-12-03', start_min: 720, end_min: 840, host_name: 'Dee', period: 'MEGA', platform: 'TikTok' },             // host, period, platform changed
    { date: '2026-12-09', start_min: 1200, end_min: 1320, host_name: 'Eve', period: 'BAU', platform: 'Shopee' },           // new
    { date: '2026-12-05', start_min: 600, end_min: 720, host_name: 'Cy', period: 'BAU', platform: 'TikTok & Shopee', cancelled: true },
  ] });
  assert.equal(p.header, 0);
  assert.deepEqual(p.changed.map(c => [c.s.date, c.what]), [['2026-12-03', ['talent', 'period', 'platform']]]);
  assert.deepEqual(p.updates.map(u => [u.row, H[u.col], u.value]), [[3, 'Talent', 'Dee'], [3, 'Period', 'Mega'], [3, 'Platform', 'TikTok']]);
  assert.equal(p.appends.length, 1); assert.equal(p.firstNewRow, 5); assert.equal(p.template, 4);
  const a = p.appends[0];
  assert.equal(a[H.indexOf('Dates')], '2026-12-09');
  assert.equal(a[H.indexOf('Day')], null);          // formula column: kept from the copied row
  assert.equal(a[H.indexOf('Total GMV')], null);
  assert.equal(a[H.indexOf('Brand name')], 'Acme');
  assert.equal(a[H.indexOf('Account')], 'Acme');
  assert.equal(a[H.indexOf('Talent')], 'Eve');
  assert.equal(a[H.indexOf('Start Time')], '20:00');
  assert.equal(a[H.indexOf('Status')], '');          // partner columns start blank
  assert.equal(a[H.indexOf('TikTok GMV')], '');
  assert.equal(a[H.indexOf('Live Voucher')], false); // checkbox unticked
  assert.equal(a[H.indexOf('Notes')], '');
  // 5 Dec is cancelled on our side: reported, not deleted. 28 Nov is another month: ignored.
  assert.deepEqual(p.extra, [{ date: '2026-12-05', start_min: 600, talent: 'Cy', cancelled: true }]);
});

test('a second push with nothing changed does nothing', () => {
  const values = [H, row('2026-12-01', 1200, 1320, 'Ann')];
  const p = planPush({ values, formulas: [H, frow(2)], year: 2026, month: 11, streams: [
    { date: '2026-12-01', start_min: 1200, end_min: 1320, host_name: 'Ann', period: 'BAU', platform: 'TikTok & Shopee' }] });
  assert.equal(p.updates.length + p.appends.length + p.extra.length, 0);
});

test('fills a blank Brand name / Account on rows already there, never overwrites one', () => {
  const r1 = row('2026-12-01', 1200, 1320, 'Ann'); r1[7] = ''; r1[8] = '';
  const r2 = row('2026-12-02', 1200, 1320, 'Bo');   // Brand name 'Acme', Account 'Brand': kept
  const p = planPush({ values: [H, r1, r2], formulas: [H, frow(2), frow(3)], year: 2026, month: 11, brand: 'Sebamed', streams: [
    { date: '2026-12-01', start_min: 1200, end_min: 1320, host_name: 'Ann', period: 'BAU', platform: 'TikTok & Shopee' },
    { date: '2026-12-02', start_min: 1200, end_min: 1320, host_name: 'Bo', period: 'BAU', platform: 'TikTok & Shopee' }] });
  assert.deepEqual(p.updates.map(u => [u.row, H[u.col], u.value]), [[1, 'Brand name', 'Sebamed'], [1, 'Account', 'Sebamed']]);
});

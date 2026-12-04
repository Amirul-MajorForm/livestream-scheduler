import { test } from 'node:test';
import assert from 'node:assert/strict';
import { buildIcs, fold, icsText } from '../lib/ics';

test('ics: Singapore times convert to UTC, including streams past midnight', () => {
  const out = buildIcs('Team', [
    { uid: 'a@x', date: '2026-12-01', start_min: 20 * 60, end_min: 22 * 60, summary: 'Acme · Ann · TikTok' },
    { uid: 'b@x', date: '2026-12-31', start_min: 22 * 60 + 30, end_min: 24 * 60 + 30, summary: 'Late' },
    { uid: 'c@x', date: '2026-12-02', start_min: 2 * 60, end_min: 4 * 60, summary: 'Early' },
  ], new Date('2026-12-04T00:00:00Z'));
  assert.match(out, /DTSTART:20261201T120000Z\r\nDTEND:20261201T140000Z/);
  assert.match(out, /DTSTART:20261231T143000Z\r\nDTEND:20261231T163000Z/);
  assert.match(out, /DTSTART:20261201T180000Z/); // 2am SGT is the previous day in UTC
  assert.ok(out.startsWith('BEGIN:VCALENDAR\r\n') && out.endsWith('END:VCALENDAR\r\n'));
  assert.equal((out.match(/BEGIN:VEVENT/g) || []).length, 3);
});

test('ics: text is escaped and long lines are folded', () => {
  assert.equal(icsText('a,b;c\\d\ne'), 'a\\,b\;c\\\\d\\ne');
  const long = 'DESCRIPTION:' + 'é'.repeat(100);
  const folded = fold(long);
  for (const l of folded.split('\r\n')) assert.ok(Buffer.byteLength(l) <= 75);
  assert.equal(folded.split('\r\n').map((l, i) => (i ? l.slice(1) : l)).join(''), long);
});

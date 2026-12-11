import { test } from 'node:test';
import assert from 'node:assert/strict';
import { planInvites, localDateTime } from '../lib/inviteplan';

test('invites: new streams are created, changed ones updated, dropped future ones cancelled', () => {
  const w = (key: string, sig: string, date = '2026-12-20') => ({ key, date, sig, attendees: ['a@x'], body: {} });
  const p = planInvites(
    [w('k1', 's1'), w('k2', 's2-new'), w('k4', 's4')],
    [{ key: 'k1', date: '2026-12-20', sig: 's1', event_id: 'e1' }, { key: 'k2', date: '2026-12-20', sig: 's2', event_id: 'e2' },
     { key: 'k3', date: '2026-12-20', sig: 's3', event_id: 'e3' }, { key: 'old', date: '2026-12-01', sig: 'x', event_id: 'e9' }],
    '2026-12-10');
  assert.deepEqual(p.create.map(x => x.key), ['k4']);
  assert.deepEqual(p.update.map(x => [x.key, x.event_id]), [['k2', 'e2']]);
  assert.deepEqual(p.cancel.map(x => x.key), ['k3']); // past invites are left alone
});

test('invites: local times, including streams that end after midnight', () => {
  assert.equal(localDateTime('2026-12-01', 21 * 60 + 30), '2026-12-01T21:30:00');
  assert.equal(localDateTime('2026-12-31', 24 * 60 + 30), '2027-01-01T00:30:00');
});

test('invites: a moved stream reuses its event quietly; a new host gets notified', () => {
  const w = (key: string, date: string, who: string[]) => ({ key, date, sig: 'new', attendees: who, body: {} });
  const s = (key: string, date: string, who: string[], id: string) => ({ key, date, sig: 'old', event_id: id, attendees: who });
  const p = planInvites(
    [w('2026-12-20|1200|Dettol|TikTok', '2026-12-20', ['a@x']),   // was 18:00, now 20:00 the same day
     w('2026-12-22|1080|MOOM|TikTok', '2026-12-22', ['b@x']),     // moved from the 21st
     w('2026-12-23|1080|Durex|TikTok', '2026-12-23', ['d@x']),    // same stream, host changed
     w('2026-12-24|1080|Oatside|TikTok', '2026-12-24', ['e@x'])], // brand new
    [s('2026-12-20|1080|Dettol|TikTok', '2026-12-20', ['a@x'], 'e1'),
     s('2026-12-21|1080|MOOM|TikTok', '2026-12-21', ['b@x'], 'e2'),
     s('2026-12-23|1080|Durex|TikTok', '2026-12-23', ['c@x'], 'e3'),
     s('2026-12-25|1080|Zenyum|TikTok', '2026-12-25', ['z@x'], 'e4')],
    '2026-12-10');
  assert.deepEqual(p.update.map(u => [u.event_id, u.fromKey.split('|')[0], u.key.split('|')[0], u.notify]).sort(), [
    ['e1', '2026-12-20', '2026-12-20', false], ['e2', '2026-12-21', '2026-12-22', false], ['e3', '2026-12-23', '2026-12-23', true]]);
  assert.deepEqual(p.create.map(x => x.key), ['2026-12-24|1080|Oatside|TikTok']);
  assert.deepEqual(p.cancel.map(x => x.event_id), ['e4']);
});

test('invites: a cancelled stream is always cancelled, never reused for the same host', () => {
  const p = planInvites(
    [{ key: '2026-12-20|1200|Dettol|TikTok', date: '2026-12-20', sig: 'n', attendees: ['a@x'], body: {} }], // same host, same day, not sent yet
    [{ key: '2026-12-20|960|Dettol|TikTok', date: '2026-12-20', sig: 'o', event_id: 'e1', attendees: ['a@x'] }],
    '2026-12-10', new Set(['2026-12-20|960|Dettol|TikTok']));
  assert.deepEqual(p.cancel.map(x => x.event_id), ['e1']);
  assert.deepEqual(p.update, []);
  assert.deepEqual(p.create.map(x => x.key), ['2026-12-20|1200|Dettol|TikTok']);
});

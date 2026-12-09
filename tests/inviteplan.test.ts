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

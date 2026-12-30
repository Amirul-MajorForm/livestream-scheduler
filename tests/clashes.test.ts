import test from 'node:test';
import assert from 'node:assert/strict';
import { findClashes, type ClashStream } from '../lib/clashes';

const s = (id: number, start: number, end: number, x: Partial<ClashStream> = {}): ClashStream => ({
  id, date: '2027-01-01', start_min: start, end_min: end, brand: 'B' + id, host: 'H' + id, room: '', phones: [], computer: '', admins: [], ...x });

test('finds overlapping double bookings, not back-to-back or cancelled ones', () => {
  const list = [
    s(1, 720, 840, { room: 'Window', phones: ['Phone 3', 'Phone 5'], computer: 'Pink', admins: ['Rachel'] }),
    s(2, 780, 900, { room: 'window', phones: ['Phone 5'], admins: ['Rachel', 'Amirul'] }),
    s(3, 840, 960, { room: 'Window', computer: 'Pink' }),            // starts when 1 ends: fine
    s(4, 720, 840, { room: 'Window', status: 'cancelled' }),
    s(5, 720, 840, { date: '2027-01-02', room: 'Window' }),
  ];
  const c = findClashes(list).map(x => `${x.kind}:${x.name}:${x.a.id}-${x.b.id}`).sort();
  assert.deepEqual(c, ['admin:Rachel:1-2', 'phone:Phone 5:1-2', 'room:Window:1-2', 'room:window:2-3']);
});

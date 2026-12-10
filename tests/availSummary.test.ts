import { test } from 'node:test';
import assert from 'node:assert/strict';
import { summariseDays } from '../lib/availSummary';

test('availability changes are grouped by hours, with runs of days collapsed', () => {
  const both = [12, 13, 18, 19, 20, 21];
  const out = summariseDays([
    { date: '2027-01-02', hours: both }, { date: '2027-01-06', hours: both }, { date: '2027-01-07', hours: [12, 13] },
    { date: '2027-01-09', hours: [18, 19, 20, 21] },
    ...['25', '26', '27', '28', '29', '30'].map(d => ({ date: '2027-01-' + d, hours: both })),
  ]);
  assert.deepEqual(out, [
    { hours: '12PM–2PM, 6PM–10PM', days: 'Sat 2 Jan, Wed 6 Jan, Mon 25 Jan to Sat 30 Jan' },
    { hours: '12PM–2PM', days: 'Thu 7 Jan' },
    { hours: '6PM–10PM', days: 'Sat 9 Jan' },
  ]);
});

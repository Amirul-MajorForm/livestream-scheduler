import { mergeHours } from './hours';
import { fmtDate } from './format';

export type DayHours = { date: string; hours: number[] };

const nextDay = (iso: string) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + 1); return d.toISOString().slice(0, 10); };

/**
 * Groups days that got the same hours, so a long change reads as a few bullets:
 *   "12PM–2PM, 6PM–10PM" on "Sat 2 Jan, Wed 6 Jan, Mon 25 Jan to Sat 30 Jan"
 * Runs of back-to-back days are shown as "from to".
 */
export function summariseDays(days: DayHours[]): { hours: string; days: string }[] {
  const groups = new Map<string, string[]>();
  [...days].sort((a, b) => a.date.localeCompare(b.date)).forEach(d => {
    const h = mergeHours(d.hours);
    groups.set(h, [...(groups.get(h) || []), d.date]);
  });
  return [...groups.entries()].map(([hours, dates]) => {
    const runs: string[][] = [];
    dates.forEach(d => { const last = runs[runs.length - 1]; if (last && nextDay(last[last.length - 1]) === d) last.push(d); else runs.push([d]); });
    return { hours, days: runs.map(r => r.length > 2 ? `${fmtDate(r[0])} to ${fmtDate(r[r.length - 1])}` : r.map(x => fmtDate(x)).join(', ')).join(', '), first: dates[0] };
  }).sort((a, b) => a.first.localeCompare(b.first)).map(({ hours, days }) => ({ hours, days }));
}

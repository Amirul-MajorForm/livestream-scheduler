import { money } from '@/lib/earnings';

/**
 * When do streams sell? Two heatmaps of the streams in view: weekday x time slot, and date of the
 * month x time slot, coloured by the chosen measure (one hue, darker = more). GMV per hour and per
 * stream only count streams with sales entered. Thin cells (fewer than 3 streams) are faded so a
 * single lucky stream doesn't read as a pattern.
 */
export interface TStream { date: string; start_min: number; hours: number; gmv: number; entered: boolean }
export type TMetric = 'gph' | 'gmv' | 'gps' | 'streams';

export const SLOTS = ['10AM–12PM', '12–2PM', '2–4PM', '4–6PM', '6–8PM', '8–10PM', '10PM–12MN'];
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
const THIN = 3, MIN_BEST = 5;

/** 2-hour slot by start time; after-midnight starts count as the late slot. */
export const slotOf = (start: number) => { const m = start % 1440; return m < 600 ? 6 : Math.min(6, Math.floor((m - 600) / 120)); };
const dowOf = (date: string) => { const [y, mo, d] = date.split('-').map(Number); return (new Date(Date.UTC(y, mo - 1, d)).getUTCDay() + 6) % 7; };

interface Cell { streams: number; hours: number; gmv: number; withSales: number; salesHours: number }
const empty = (): Cell => ({ streams: 0, hours: 0, gmv: 0, withSales: 0, salesHours: 0 });
const add = (c: Cell, s: TStream) => { c.streams++; c.hours += s.hours; if (s.entered) { c.withSales++; c.salesHours += s.hours; c.gmv += s.gmv; } };
const value = (c: Cell, m: TMetric) =>
  m === 'streams' ? c.streams : m === 'gmv' ? c.gmv : m === 'gph' ? (c.salesHours ? c.gmv / c.salesHours : 0) : (c.withSales ? c.gmv / c.withSales : 0);
const short = (v: number, m: TMetric) => m === 'streams' ? String(v)
  : v >= 1e6 ? `$${(v / 1e6).toFixed(1)}M` : v >= 1e4 ? `$${Math.round(v / 1e3)}k` : v >= 1e3 ? `$${(v / 1e3).toFixed(1)}k` : `$${Math.round(v)}`;
const tip = (title: string, c: Cell) => `${title}\n${c.streams} stream${c.streams === 1 ? '' : 's'} · ${Math.round(c.hours * 10) / 10} h` +
  (c.withSales ? `\nGMV ${money(c.gmv)}\n${money(c.gmv / (c.salesHours || 1))} per hour · ${money(c.gmv / c.withSales)} per stream` : '\nNo sales entered') +
  (c.streams < THIN ? '\nFew streams: treat with care' : '');

function Grid({ rows, cells, rowTotals, colTotals, all, metric, rowLabel, rowNote }: {
  rows: string[]; cells: Cell[][]; rowTotals: Cell[]; colTotals: Cell[]; all: Cell; metric: TMetric; rowLabel: string; rowNote?: (i: number) => string;
}) {
  const vals = cells.flat().filter(c => c.streams).map(c => value(c, metric));
  const max = Math.max(1e-9, ...vals);
  const td = (c: Cell, title: string, key: string | number) => {
    if (!c.streams) return <td key={key} className="num heat-empty" />;
    const v = value(c, metric), k = v / max;
    return (
      <td key={key} className={'num heat' + (k > 0.55 ? ' dark' : '') + (c.streams < THIN ? ' thin' : '')}
        style={{ '--k': `${Math.round(6 + k * 84)}%` } as React.CSSProperties} data-tip={tip(title, c)}>
        {short(v, metric)}
      </td>
    );
  };
  return (
    <table className="compact heat-matrix timing-grid">
      <thead>
        <tr><th>{rowLabel}</th>{SLOTS.map(s => <th key={s} className="num">{s}</th>)}<th className="num">All times</th></tr>
      </thead>
      <tbody>
        {rows.map((r, i) => (
          <tr key={r}>
            <td><strong>{r}</strong>{rowNote?.(i) ? <span className="row-note">{rowNote(i)}</span> : null}</td>
            {cells[i].map((c, j) => td(c, `${r} · ${SLOTS[j]}`, j))}
            <td className="num total-cell" data-tip={tip(`${r} · all times`, rowTotals[i])}>{rowTotals[i].streams ? short(value(rowTotals[i], metric), metric) : ''}</td>
          </tr>
        ))}
      </tbody>
      <tfoot>
        <tr className="total-row">
          <td>All days</td>
          {colTotals.map((c, j) => <td key={j} className="num" data-tip={tip(`${SLOTS[j]} · all days`, c)}>{c.streams ? short(value(c, metric), metric) : ''}</td>)}
          <td className="num" data-tip={tip('Everything in view', all)}>{short(value(all, metric), metric)}</td>
        </tr>
      </tfoot>
    </table>
  );
}

export default function TimingHeatmap({ streams, metric }: { streams: TStream[]; metric: TMetric }) {
  const wk = DOW.map(() => SLOTS.map(empty)), wkRow = DOW.map(empty);
  const dm = Array.from({ length: 31 }, () => SLOTS.map(empty)), dmRow = Array.from({ length: 31 }, empty);
  const col = SLOTS.map(empty), all = empty();
  for (const s of streams) {
    const sl = slotOf(s.start_min), w = dowOf(s.date), d = Number(s.date.slice(8, 10)) - 1;
    add(wk[w][sl], s); add(wkRow[w], s); add(dm[d][sl], s); add(dmRow[d], s); add(col[sl], s); add(all, s);
  }
  // Best weekday + slot combinations (with enough streams to mean something).
  const best = wk.flatMap((r, i) => r.map((c, j) => ({ c, label: `${DOW[i]} ${SLOTS[j]}` })))
    .filter(x => x.c.streams >= MIN_BEST && (metric === 'streams' || x.c.withSales >= MIN_BEST))
    .sort((a, b) => value(b.c, metric) - value(a.c, metric)).slice(0, 3);
  const mName = metric === 'gph' ? 'GMV per hour' : metric === 'gmv' ? 'total GMV' : metric === 'gps' ? 'GMV per stream' : 'number of streams';
  const fmt = (c: Cell) => metric === 'streams' ? `${c.streams} streams` : money(value(c, metric)) + (metric === 'gph' ? '/h' : '');
  return (
    <>
      {best.length > 0 && (
        <div className="timing-best">
          <span className="small muted">Best by {mName} (slots with {MIN_BEST}+ streams):</span>
          {best.map((b, i) => (
            <span key={b.label} className="best-pill" data-tip={tip(b.label, b.c)}><strong>{i + 1}.</strong> {b.label} &middot; {fmt(b.c)}</span>
          ))}
        </div>
      )}
      <h3>Day of the week &times; time</h3>
      <div className="table-wrap">
        <Grid rows={DOW} cells={wk} rowTotals={wkRow} colTotals={col} all={all} metric={metric} rowLabel="Day" />
      </div>
      <h3>Date of the month &times; time</h3>
      <p className="small muted" style={{ marginTop: -4 }}>Shows the sale dates: Double Digit falls on day = month (9.9, 10.10, 11.11), Mid-Month on the 14th&ndash;15th, Payday on the 24th&ndash;25th.</p>
      <div className="table-wrap scroll-y">
        <Grid rows={dm.map((_, i) => String(i + 1))} cells={dm} rowTotals={dmRow} colTotals={col} all={all} metric={metric} rowLabel="Date"
          rowNote={i => (i === 13 || i === 14 ? 'Mid-Month' : i === 23 || i === 24 ? 'Payday' : '')} />
      </div>
      <p className="small muted">Faded cells have fewer than {THIN} streams. GMV per hour and per stream count only streams with sales entered. A stream is placed in the 2-hour slot it starts in.</p>
    </>
  );
}

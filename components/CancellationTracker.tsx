import Link from 'next/link';
import { query } from '@/lib/db';
import { splitHosts } from '@/lib/earnings';
import { MONTH_NAMES, fmtDate, formatTime, fmtDateTime } from '@/lib/format';
import { CANCELLED_BY, cancelledByLabel } from '@/lib/cancel';
import { setCancelledBy } from '@/app/admin/actions';
import BrandPill from './BrandPill';

type SP = { y?: string; cb?: string; b?: string; h?: string; hc?: string };
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b ? `${r1((a / b) * 100)}%` : '—');
const BY_KEYS = [...CANCELLED_BY.map(c => c.value), ''] as string[];

/**
 * Cancellations across months, from each month's published schedule: hours cancelled, who
 * cancelled (host, brand, MajorForm, other), and which hosts cancel, month on month.
 */
export default async function CancellationTracker({ sp, colors }: { sp: SP; colors: Record<string, string> }) {
  const rows = await query(`SELECT m.year, m.month, m.published_run_id AS run_id, s.id, s.date, s.start_min, s.end_min, s.host_name, s.brand, s.platform,
      s.period, s.status, s.cancel_reason, s.cancelled_by, s.cancelled_at
    FROM months m JOIN scheduled_streams s ON s.run_id = m.published_run_id ORDER BY s.date, s.start_min`);
  const years = [...new Set(rows.map(r => Number(r.year)))].sort();
  const year = years.includes(Number(sp.y)) ? Number(sp.y) : null;
  const cb = BY_KEYS.includes(sp.cb ?? '_') || sp.cb === 'none' ? sp.cb! : null;
  const hostCount = sp.hc === 'all' ? 'all' : 'host';
  type Row = Record<string, any> & { ym: number; hours: number; hosts: string[]; by: string; d: string };
  const all: Row[] = rows.map((r: Record<string, any>): Row => ({
    ...r, ym: Number(r.year) * 12 + Number(r.month), hours: Math.max(0, (r.end_min - r.start_min) / 60),
    hosts: splitHosts(r.host_name), by: (r.cancelled_by || '') as string, d: String(r.date).slice(0, 10),
  })).filter(r => (year == null || Number(r.year) === year) && (!sp.b || r.brand === sp.b) && (!sp.h || r.hosts.includes(sp.h)));
  const brands = [...new Set(rows.map(r => String(r.brand)))].sort((a, b) => a.localeCompare(b));
  const hostsAll = [...new Set(rows.flatMap(r => splitHosts(r.host_name)))].sort((a, b) => a.localeCompare(b));
  const byOk = (r: { by: string }) => cb == null || (cb === 'none' ? !r.by : r.by === cb);
  const canc = all.filter(r => r.status === 'cancelled' && byOk(r));
  const months = [...new Set(all.map(r => r.ym))].sort((a, b) => a - b);
  const mLabel = (ym: number) => `${MONTH_NAMES[ym % 12].slice(0, 3)} ${String(Math.floor(ym / 12)).slice(2)}`;
  const sum = (xs: { hours: number }[]) => xs.reduce((a, x) => a + x.hours, 0);
  const schedH = sum(all), cancH = sum(canc);
  const filtered = !!(year != null || cb != null || sp.b || sp.h);
  const q = (o: Partial<SP>) => {
    const p = new URLSearchParams({ tab: 'cancellations' });
    const m = { y: sp.y, cb: sp.cb, b: sp.b, h: sp.h, hc: sp.hc, ...o };
    Object.entries(m).forEach(([k, v]) => { if (v) p.set(k, v); });
    return '/admin/analysis?' + p.toString();
  };

  // Month on month: scheduled vs cancelled, split by who cancelled.
  const monthRows = months.map(ym => {
    const inM = all.filter(r => r.ym === ym), c = canc.filter(r => r.ym === ym);
    return { ym, sched: sum(inM), n: inM.length, cn: c.length, ch: sum(c), by: Object.fromEntries(BY_KEYS.map(k => [k, sum(c.filter(r => r.by === k))])) };
  });
  // Hosts month on month: hours of their streams cancelled (by the host, or for any reason).
  const hostPool = all.filter(r => r.status === 'cancelled' && (hostCount === 'all' ? byOk(r) : r.by === 'host'));
  const hostMap = new Map<string, { total: number; n: number; per: Map<number, { h: number; n: number }>; sched: number }>();
  hostPool.forEach(r => r.hosts.forEach(h => {
    const e = hostMap.get(h) ?? { total: 0, n: 0, per: new Map(), sched: 0 };
    e.total += r.hours; e.n++;
    const p = e.per.get(r.ym) ?? { h: 0, n: 0 }; p.h += r.hours; p.n++; e.per.set(r.ym, p);
    hostMap.set(h, e);
  }));
  all.forEach(r => r.hosts.forEach(h => { const e = hostMap.get(h); if (e) e.sched += r.hours; }));
  const hostRows = [...hostMap.entries()].sort((a, b) => b[1].total - a[1].total || a[0].localeCompare(b[0]));
  const maxCell = Math.max(1, ...hostRows.flatMap(([, e]) => [...e.per.values()].map(p => p.h)));
  const notRecorded = all.filter(r => r.status === 'cancelled' && !r.by).length;
  const byTotals = BY_KEYS.map(k => ({ k, h: sum(canc.filter(r => r.by === k)), n: canc.filter(r => r.by === k).length })).filter(x => x.n);

  return (
    <>
      <form className="sales-filters" action="/admin/analysis">
        <input type="hidden" name="tab" value="cancellations" />
        <select name="y" defaultValue={year ?? ''} aria-label="Year"><option value="">All years</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
        <select name="cb" defaultValue={cb ?? ''} aria-label="Cancelled by">
          <option value="">Cancelled by anyone</option>
          {CANCELLED_BY.map(c => <option key={c.value} value={c.value}>By {c.label.toLowerCase()}</option>)}
          <option value="none">Not recorded</option>
        </select>
        <select name="b" defaultValue={sp.b || ''} aria-label="Brand"><option value="">All brands</option>{brands.map(b => <option key={b}>{b}</option>)}</select>
        <select name="h" defaultValue={sp.h || ''} aria-label="Host"><option value="">All hosts</option>{hostsAll.map(h => <option key={h}>{h}</option>)}</select>
        {sp.hc && <input type="hidden" name="hc" value={sp.hc} />}
        <button type="submit" className="primary">Apply</button>
        {filtered && <Link href={q({ y: undefined, cb: undefined, b: undefined, h: undefined })} className="small">Clear filters</Link>}
      </form>

      <div className="kpis">
        <div className="kpi"><div className="lab">Hours cancelled</div><div className="v bad">{r1(cancH)} h</div><div className="s">{pct(cancH, schedH)} of {r1(schedH)} h scheduled</div></div>
        <div className="kpi"><div className="lab">Streams cancelled</div><div className="v">{canc.length}</div><div className="s">of {all.length} in published schedules</div></div>
        {byTotals.slice(0, 4).map(x => (
          <div key={x.k} className="kpi"><div className="lab">By {cancelledByLabel(x.k).toLowerCase()}</div><div className="v">{r1(x.h)} h</div><div className="s">{x.n} stream{x.n === 1 ? '' : 's'} &middot; {pct(x.h, cancH)}</div></div>
        ))}
      </div>
      {notRecorded > 0 && (
        <div className="notice info slim">
          {notRecorded} cancellation{notRecorded === 1 ? ' was' : 's were'} made before the app asked who cancelled, so {notRecorded === 1 ? 'it is' : 'they are'} &ldquo;Not recorded&rdquo;.
          Set who cancelled in the list at the bottom to count {notRecorded === 1 ? 'it' : 'them'} properly.
        </div>
      )}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Month on month</h2>
        <p className="small muted" style={{ marginTop: 0 }}>From each month&rsquo;s published schedule. Hours are stream hours (a TikTok &amp; Shopee stream counts once).</p>
        <div className="table-wrap">
          <table className="compact canc-grid">
            <thead><tr>
              <th>Month</th><th className="num">Scheduled</th><th className="num">Cancelled</th><th className="num">% cancelled</th>
              {BY_KEYS.filter(k => monthRows.some(m => m.by[k] > 0)).map(k => <th key={k} className="num">By {cancelledByLabel(k).toLowerCase()}</th>)}
            </tr></thead>
            <tbody>
              {monthRows.map(m => (
                <tr key={m.ym}>
                  <td className="nw">{mLabel(m.ym)}</td>
                  <td className="num">{r1(m.sched)} h <span className="muted small">({m.n})</span></td>
                  <td className={'num' + (m.cn ? '' : ' zero')}>{r1(m.ch)} h <span className="muted small">({m.cn})</span></td>
                  <td className={'num' + (m.cn ? '' : ' zero')}>{pct(m.ch, m.sched)}</td>
                  {BY_KEYS.filter(k => monthRows.some(x => x.by[k] > 0)).map(k => <td key={k} className={'num' + (m.by[k] ? '' : ' zero')}>{m.by[k] ? `${r1(m.by[k])} h` : '—'}</td>)}
                </tr>
              ))}
              {!monthRows.length && <tr><td colSpan={4} className="muted">No published schedules match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <div className="host-sched-head">
          <div>
            <h2 style={{ margin: 0 }}>Hosts, month on month</h2>
            <p className="small muted" style={{ margin: '4px 0 0' }}>
              {hostCount === 'host' ? 'Hours each host cancelled themselves.' : 'Hours of each host’s streams that were cancelled, whoever cancelled.'} Darker = more.
              Rate = cancelled hours out of all the hours they were scheduled.
            </p>
          </div>
          <div className="seg" role="tablist" aria-label="Which cancellations">
            <Link href={q({ hc: undefined })} className={hostCount === 'host' ? 'on' : ''}>Cancelled by host</Link>
            <Link href={q({ hc: 'all' })} className={hostCount === 'all' ? 'on' : ''}>All cancellations</Link>
          </div>
        </div>
        <div className="table-wrap" style={{ marginTop: 10 }}>
          <table className="compact canc-grid">
            <thead><tr><th>Host</th>{months.map(ym => <th key={ym} className="num">{mLabel(ym)}</th>)}<th className="num">Total</th><th className="num">Rate</th></tr></thead>
            <tbody>
              {hostRows.map(([h, e]) => (
                <tr key={h}>
                  <td className="nw"><Link href={q({ h })}>{h}</Link></td>
                  {months.map(ym => {
                    const p = e.per.get(ym);
                    return <td key={ym} className={'num' + (p ? '' : ' zero')}>{p
                      ? <span className="canc-heat" style={{ background: `rgba(248, 113, 113, ${0.2 + 0.55 * (p.h / maxCell)})` }} title={`${p.n} stream${p.n === 1 ? '' : 's'}`}>{r1(p.h)} h</span>
                      : '—'}</td>;
                  })}
                  <td className="num"><strong>{r1(e.total)} h</strong> <span className="muted small">({e.n})</span></td>
                  <td className="num">{pct(e.total, e.sched)}</td>
                </tr>
              ))}
              {!hostRows.length && <tr><td colSpan={months.length + 3} className="muted">
                {hostCount === 'host' ? 'No cancellations by hosts yet' + (notRecorded ? ' (older cancellations have no “who” recorded).' : '.') : 'No cancellations match.'}
              </td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>Cancelled streams <span className="muted small">({canc.length})</span></h2>
        <div className="table-wrap" style={{ maxHeight: 520, overflow: 'auto' }}>
          <table className="compact">
            <thead><tr><th>Stream</th><th>Host</th><th>Hours</th><th>Cancelled by</th><th>Reason</th><th>When</th></tr></thead>
            <tbody>
              {[...canc].reverse().map(r => (
                <tr key={r.id}>
                  <td className="nw"><Link href={`/admin/runs/${r.run_id}?st=cancelled#s${r.id}`}>{fmtDate(r.d)} {formatTime(r.start_min)}</Link> &middot; <BrandPill brand={r.brand} color={colors[r.brand]} /> <span className="muted small">{r.platform}</span></td>
                  <td>{r.host_name || <span className="muted">No host</span>}</td>
                  <td className="nw">{r1(r.hours)} h</td>
                  <td>
                    <form action={setCancelledBy} className="inline">
                      <input type="hidden" name="id" value={r.id} />
                      <input type="hidden" name="returnTo" value={q({})} />
                      <select name="cancelled_by" defaultValue={r.by} aria-label="Who cancelled" className={r.by ? '' : 'warn-select'}>
                        {!r.by && <option value="">Not recorded</option>}
                        {CANCELLED_BY.map(c => <option key={c.value} value={c.value}>{c.label}</option>)}
                      </select>
                      <button type="submit" className="link small">Save</button>
                    </form>
                  </td>
                  <td className="small">{r.cancel_reason || <span className="muted">No reason given</span>}</td>
                  <td className="small muted nw">{r.cancelled_at ? fmtDateTime(r.cancelled_at) : ''}</td>
                </tr>
              ))}
              {!canc.length && <tr><td colSpan={6} className="muted">No cancellations match.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>
    </>
  );
}

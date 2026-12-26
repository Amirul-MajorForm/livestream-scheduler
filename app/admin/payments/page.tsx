import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { loadBrandColors } from '@/lib/brandPalette';
import { money } from '@/lib/earnings';
import { MONTH_NAMES, fmtDate, fmtRange } from '@/lib/format';
import { paymentMonths, loadPayLines, addLine, emptyTotals, type PayLine, type PayTotals } from '@/lib/hostPayments';
import FilterForm from '@/components/FilterForm';
import BrandPill from '@/components/BrandPill';
import PlatformTag from '@/components/PlatformTag';

export const dynamic = 'force-dynamic';

type SP = { m?: string; b?: string; h?: string; st?: string };
const r1 = (x: number) => Math.round(x * 10) / 10;
const STATE_LABEL: Record<PayLine['state'], string> = { paid: 'Paid', due: 'To pay', awaiting: 'Sales not entered', nofee: 'No fee' };
const STATE_CLASS: Record<PayLine['state'], string> = { paid: 'ok', due: 'warn', awaiting: '', nofee: 'bad' };

/**
 * What each host is owed for a month, across every brand they hosted: month, then brand, then host.
 * Fees are worked out from Payment rates (or a fee exception keyed in for the stream); a stream with two
 * hosts is split equally. Only streams that have happened (or have sales entered) are counted.
 */
export default async function HostPaymentsPage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireAdmin();
  const sp = await searchParams;
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const months = await paymentMonths();
  const key = (m: { year: number; month: number }) => `${m.year}-${m.month}`;
  // Default: the latest month that has started.
  const started = months.filter(m => `${m.year}-${String(m.month + 1).padStart(2, '0')}-01` <= today);
  const m = months.find(x => key(x) === sp.m) ?? started[0] ?? months[0];

  if (!m) return (<><h1>Host payments</h1><p className="muted">No published schedules yet.</p></>);

  const all = await loadPayLines(m, today);
  const colors = await loadBrandColors(all.map(l => l.brand));
  const brands = [...new Set(all.map(l => l.brand))].sort();
  const hosts = [...new Set(all.map(l => l.host))].sort();
  const lines = all.filter(l => (!sp.b || l.brand === sp.b) && (!sp.h || l.host === sp.h) && (!sp.st || l.state === sp.st));

  const tot = emptyTotals();
  const byHost = new Map<string, PayTotals & { brands: Set<string> }>();
  const byBrand = new Map<string, { t: PayTotals; hosts: Map<string, PayTotals> }>();
  for (const l of lines) {
    addLine(tot, l);
    const h = byHost.get(l.host) ?? { ...emptyTotals(), brands: new Set<string>() }; addLine(h, l); h.brands.add(l.brand); byHost.set(l.host, h);
    const b = byBrand.get(l.brand) ?? { t: emptyTotals(), hosts: new Map() }; addLine(b.t, l);
    const bh = b.hosts.get(l.host) ?? emptyTotals(); addLine(bh, l); b.hosts.set(l.host, bh); byBrand.set(l.brand, b);
  }
  const hostRows = [...byHost].sort((a, b) => b[1].fee - a[1].fee || a[0].localeCompare(b[0]));
  const brandRows = [...byBrand].sort((a, b) => b[1].t.fee - a[1].t.fee || a[0].localeCompare(b[0]));
  const monthName = `${MONTH_NAMES[m.month]} ${m.year}`;
  const q = (o: Partial<SP>) => {
    const p = new URLSearchParams();
    const merged = { m: key(m), b: sp.b, h: sp.h, st: sp.st, ...o };
    Object.entries(merged).forEach(([k, v]) => { if (v) p.set(k, v); });
    return `/admin/payments?${p}`;
  };
  const filtered = !!(sp.b || sp.h || sp.st);
  const awaitingHosts = [...new Set(lines.filter(l => l.state === 'awaiting').map(l => l.host))];
  const nums = (t: PayTotals) => [
    <td key="s" className="num">{t.streams}</td>,
    <td key="h" className="num">{r1(t.hours)}</td>,
    <td key="g" className="num">{money(t.gmv)}</td>,
    <td key="f" className="num"><strong>{money(t.fee)}</strong></td>,
    <td key="p" className="num">{t.paid ? money(t.paid) : <span className="muted">—</span>}</td>,
    <td key="d" className="num">{t.due ? <strong className="warn-text">{money(t.due)}</strong> : <span className="muted">—</span>}</td>,
    <td key="a" className="num">{t.awaiting ? <span className="badge">{t.awaiting}</span> : <span className="muted">—</span>}</td>,
  ];
  const head = <><th className="num">Streams</th><th className="num">Hours</th><th className="num">GMV</th><th className="num">Talent fee</th><th className="num">Paid</th><th className="num">Still to pay</th>
    <th className="num tip" data-tip="Streams that have happened but have no sales entered yet, so their fee isn't worked out.">Awaiting sales</th></>;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Host payments</h1>
          <p className="muted" style={{ margin: 0 }}>What each host is owed for the month across every brand they hosted. Fees come from Payment rates (or a fee exception keyed in on the Sales tab); a stream with two hosts is split equally.</p>
        </div>
        <div className="row-actions">
          <a className="btn" href={`/admin/payments/export?m=${key(m)}`}>Export CSV</a>
          <a className="btn" href={`/admin/payments/export?m=${key(m)}&detail=1`}>Export streams</a>
        </div>
      </div>

      <FilterForm className="sales-filters">
        <select name="m" defaultValue={key(m)} aria-label="Month">
          {months.map(x => <option key={key(x)} value={key(x)}>{MONTH_NAMES[x.month]} {x.year}</option>)}
        </select>
        <select name="b" defaultValue={sp.b || ''} aria-label="Brand"><option value="">All brands</option>{brands.map(b => <option key={b}>{b}</option>)}</select>
        <select name="h" defaultValue={sp.h || ''} aria-label="Host"><option value="">All hosts</option>{hosts.map(h => <option key={h}>{h}</option>)}</select>
        <select name="st" defaultValue={sp.st || ''} aria-label="Status">
          <option value="">Any status</option><option value="due">To pay</option><option value="paid">Paid</option><option value="awaiting">Sales not entered</option><option value="nofee">No fee</option>
        </select>
        {filtered && <Link href={q({ b: undefined, h: undefined, st: undefined })} className="small">Clear filters</Link>}
      </FilterForm>

      <div className="kpis">
        <div className="kpi"><div className="lab">Talent fees</div><div className="v">{money(tot.fee)}</div><div className="s">{monthName}{filtered ? ' (filtered)' : ''}</div></div>
        <div className="kpi"><div className="lab">Paid</div><div className="v ok">{money(tot.paid)}</div><div className="s">marked Paid on the Sales tab</div></div>
        <div className="kpi"><div className="lab">Still to pay</div><div className={'v ' + (tot.due ? 'warn' : '')}>{money(tot.due)}</div><div className="s">{hostRows.filter(([, t]) => t.due > 0).length} host{hostRows.filter(([, t]) => t.due > 0).length === 1 ? '' : 's'}</div></div>
        <div className="kpi"><div className="lab">Hosts</div><div className="v">{byHost.size}</div><div className="s">{tot.streams} stream shares &middot; {r1(tot.hours)} h</div></div>
        <div className="kpi tip" data-tip="Streams that have happened but have no sales entered: their fee will be added once GMV is entered on the Sales tab."><div className="lab">Awaiting sales</div><div className="v">{tot.awaiting}</div><div className="s">{awaitingHosts.length ? `${awaitingHosts.length} host${awaitingHosts.length === 1 ? '' : 's'}` : 'all entered'}</div></div>
      </div>
      {tot.nofee > 0 && <div className="notice warn slim">{tot.nofee} stream{tot.nofee === 1 ? ' has' : 's have'} sales but no fee (no Payment rate fits). <Link href={q({ st: 'nofee' })}>Show them</Link>, then add the rate or key in a fee exception on the <Link href={`/admin/months/${m.id}?tab=sales`}>Sales tab</Link>.</div>}

      <div className="card">
        <h2 style={{ marginTop: 0 }}>By host</h2>
        <div className="table-wrap">
          <table className="compact">
            <thead><tr><th>Host</th><th>Brands</th>{head}</tr></thead>
            <tbody>
              {hostRows.map(([h, t]) => (
                <tr key={h} className={sp.h === h ? 'sel' : ''}>
                  <td className="nw"><Link href={q({ h: sp.h === h ? undefined : h })}>{h}</Link></td>
                  <td><span className="pill-row">{[...t.brands].sort().map(b => <BrandPill key={b} brand={b} color={colors[b]} />)}</span></td>
                  {nums(t)}
                </tr>
              ))}
              {!hostRows.length && <tr><td colSpan={9} className="muted">Nothing for {monthName}{filtered ? ' with these filters' : ''}.</td></tr>}
            </tbody>
            {hostRows.length > 1 && <tfoot><tr className="total-row"><td>Total</td><td />{nums(tot)}</tr></tfoot>}
          </table>
        </div>
      </div>

      <div className="card">
        <h2 style={{ marginTop: 0 }}>By brand, then host</h2>
        <div className="table-wrap">
          <table className="compact">
            <thead><tr><th>Brand / host</th>{head}</tr></thead>
            <tbody>
              {brandRows.map(([b, x]) => [
                <tr key={b} className="group-row">
                  <td><Link href={q({ b: sp.b === b ? undefined : b })}><BrandPill brand={b} color={colors[b]} /></Link></td>
                  {nums(x.t)}
                </tr>,
                ...[...x.hosts].sort((a, c) => c[1].fee - a[1].fee || a[0].localeCompare(c[0])).map(([h, t]) => (
                  <tr key={b + '|' + h}>
                    <td style={{ paddingLeft: 28 }}><Link href={q({ h: sp.h === h ? undefined : h })}>{h}</Link></td>
                    {nums(t)}
                  </tr>
                )),
              ])}
              {!brandRows.length && <tr><td colSpan={8} className="muted">Nothing to show.</td></tr>}
            </tbody>
          </table>
        </div>
      </div>

      {sp.h && (
        <div className="card">
          <h2 style={{ marginTop: 0 }}>{sp.h}&rsquo;s streams in {monthName}</h2>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Date &amp; time</th><th>Brand</th><th>Platform</th><th>Period</th><th>Shared with</th><th className="num">Hours</th><th className="num">GMV</th><th className="num">Talent fee</th><th>Status</th></tr></thead>
              <tbody>
                {lines.map((l, i) => (
                  <tr key={i}>
                    <td className="nw">{fmtDate(l.date)} <span className="muted">{fmtRange(l.start_min, l.end_min)}</span></td>
                    <td><BrandPill brand={l.brand} color={colors[l.brand]} /></td>
                    <td><PlatformTag platform={l.platform} short /></td>
                    <td>{l.period === 'MEGA' ? <span className="badge mega">Mega</span> : <span className="badge">BAU</span>}</td>
                    <td className={l.coHosts.length ? '' : 'muted'}>{l.coHosts.join(', ') || '—'}</td>
                    <td className="num">{r1(l.hours)}</td>
                    <td className="num">{l.gmv == null ? '—' : money(l.gmv)}</td>
                    <td className="num">
                      <strong>{l.fee == null ? '—' : money(l.fee)}</strong>
                      {l.exception != null && <span className="rec-mark fx-mark tip" data-tip={`Fee exception${l.exception ? ': ' + l.exception : ''}`}>ex</span>}
                    </td>
                    <td><span className={'badge ' + STATE_CLASS[l.state]}>{STATE_LABEL[l.state]}</span>{l.payStatus && l.state !== 'paid' && <span className="small muted"> {l.payStatus}</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      )}
      <p className="small muted">
        Paid = payment status Paid (or Paid to Host, Pending Payment From Brand) on the <Link href={`/admin/months/${m.id}?tab=sales`}>Sales tab for {monthName}</Link>, where fees, GMV and statuses are edited.
        Click a host or brand to filter; click again to clear.
      </p>
    </>
  );
}

import Link from 'next/link';
import { requireRevenueViewer, revenueViewers } from '@/lib/revenueAccess';
import { loadAnalysis, analysisYears, type AStream } from '@/lib/analysis';
import { loadBrandColors } from '@/lib/brandPalette';
import { query } from '@/lib/db';
import { money } from '@/lib/earnings';
import { MONTH_NAMES, fmtDateTime } from '@/lib/format';
import { asRate, clientCharge, type ClientRate } from '@/lib/revenue';
import { importClientRates } from '../actions';
import SortTable from '@/components/SortTable';
import BrandPill from '@/components/BrandPill';
import BarChart from '@/components/BarChart';
import Flash from '@/components/Flash';
import ClientRatesTable, { type ClientRateRow } from '@/components/ClientRatesTable';
import { loadRates } from '@/lib/rates';

export const dynamic = 'force-dynamic';

type SP = { y?: string; mf?: string; mt?: string; b?: string; tab?: string; ok?: string; bad?: string };
const r1 = (x: number) => Math.round(x * 10) / 10;
const pct = (a: number, b: number) => (b ? `${r1((a / b) * 100)}%` : '—');
interface Agg { streams: number; hours: number; gmv: number; rev: number; fee: number; missing: number; phours: number }
const empty = (): Agg => ({ streams: 0, hours: 0, gmv: 0, rev: 0, fee: 0, missing: 0, phours: 0 });

/**
 * Revenue & profit, for the people in 'revenue_viewers' only: what clients are charged for each
 * stream (client rates from the revenue sheet), the talent fee paid for it, and what's left.
 */
export default async function RevenuePage({ searchParams }: { searchParams: Promise<SP> }) {
  await requireRevenueViewer();
  const sp = await searchParams;
  const years = await analysisYears();
  const year = years.includes(Number(sp.y)) ? Number(sp.y) : null;
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const [streams, rateRows, viewers] = await Promise.all([
    loadAnalysis(year == null ? years : [year], today),
    query<ClientRate & { updated_at: string }>('SELECT * FROM client_rates ORDER BY lower(brand), label'),
    revenueViewers(),
  ]);
  const rates = rateRows.map(asRate);
  const tab = sp.tab === 'rates' ? 'rates' : 'overview';
  // For the rates view: each client rate with its matching talent rate (same brand, version, period, platform, tier, band).
  const talent = await loadRates();
  // Tiers match by name: the two sheets write Tier 1's lower bound differently ("0" vs "-").
  const rk = (r: { brand: string; label: string; period: string; stream_type: string; tier: string; gmv_min: unknown }) =>
    [r.brand.toLowerCase(), r.label, r.period, r.stream_type, r.tier, r.tier ? '' : r.gmv_min == null ? '' : Number(r.gmv_min)].join('|');
  const talentBy = new Map(talent.map(t => [rk(t), t]));
  const rateTable: ClientRateRow[] = rates.map(r => {
    const t = talentBy.get(rk(r));
    return { id: r.id, brand: r.brand, label: r.label, period: r.period, stream_type: r.stream_type, method: r.method, tier: r.tier, gmv_min: r.gmv_min, gmv_max: r.gmv_max,
      charged: { base: r.base_per_hour, comms: r.total_comms, tt: r.tiktok_comms, sp: r.shopee_comms },
      talent: t ? { base: Number(t.base_per_hour), comms: Number(t.total_comms), tt: Number(t.tiktok_comms), sp: Number(t.shopee_comms) } : null };
  });
  const lastImport = rateRows.reduce((a, r) => (String(r.updated_at) > a ? String(r.updated_at) : a), '');
  const mf = sp.mf ? Number(sp.mf) : null, mt = sp.mt ? Number(sp.mt) : null;

  // Only streams with sales entered count: that's when the talent fee and the client's commission are known.
  const inView = streams.filter(s => (mf == null || s.month >= mf) && (mt == null || s.month <= mt) && (!sp.b || s.brand === sp.b));
  const counted = inView.filter(s => s.entered);
  const notEntered = inView.length - counted.length;
  // A stream needs both sides to count: a client rate (revenue) and a talent fee (cost).
  const rows = counted.map(s => { const c = clientCharge(rates, s, s.rateLabel); return { s, ...c, revenue: s.feeKnown ? c.revenue : null, noFee: !s.feeKnown }; });
  const colors = await loadBrandColors([...streams.map(s => s.brand), ...rates.map(r => r.brand)]);

  const add = (a: Agg, x: { s: AStream; revenue: number | null }) => {
    a.streams++; a.hours += x.s.hours; a.gmv += x.s.gmv; a.fee += x.s.fee;
    if (x.revenue == null) a.missing++; else { a.rev += x.revenue; a.phours += x.s.hours; }
  };
  const tot = empty(); rows.forEach(x => add(tot, x));
  // Profit only over streams that have a client rate, so a missing rate doesn't show as a loss.
  const priced = rows.filter(x => x.revenue != null);
  const pricedFee = priced.reduce((a, x) => a + x.s.fee, 0);
  const profit = tot.rev - pricedFee;

  const ymOf = (s: AStream) => s.year * 12 + s.month;
  const mLabel = (ym: number) => `${MONTH_NAMES[ym % 12].slice(0, 3)} ${String(Math.floor(ym / 12)).slice(2)}`;
  const byMonth = new Map<number, Agg & { pfee: number }>();
  const byBrand = new Map<string, Agg & { pfee: number }>();
  const grid = new Map<string, Map<number, { rev: number; pfee: number }>>();
  for (const x of rows) {
    const ym = ymOf(x.s);
    for (const [map, k] of [[byMonth, ym], [byBrand, x.s.brand]] as const) {
      const a = (map as Map<typeof k, Agg & { pfee: number }>).get(k) ?? { ...empty(), pfee: 0 };
      add(a, x); if (x.revenue != null) a.pfee += x.s.fee;
      (map as Map<typeof k, Agg & { pfee: number }>).set(k, a);
    }
    if (x.revenue != null) {
      const g = grid.get(x.s.brand) ?? new Map(); const c = g.get(ym) ?? { rev: 0, pfee: 0 };
      c.rev += x.revenue; c.pfee += x.s.fee; g.set(ym, c); grid.set(x.s.brand, g);
    }
  }
  const months = [...byMonth.keys()].sort((a, b) => a - b);
  const brandRows = [...byBrand.entries()].sort((a, b) => b[1].rev - a[1].rev);
  const missing = new Map<string, number>();
  const noFee = new Map<string, number>();
  rows.filter(x => x.noFee).forEach(x => noFee.set(x.s.brand, (noFee.get(x.s.brand) ?? 0) + 1));
  rows.filter(x => x.revenue == null && !x.noFee).forEach(x => { const k = `${x.s.brand}${x.s.rateLabel ? ' · ' + x.s.rateLabel : ''}`; missing.set(k, (missing.get(k) ?? 0) + 1); });
  const allBrands = [...new Set(streams.map(s => s.brand))].sort((a, b) => a.localeCompare(b));
  const filtered = year != null || mf != null || mt != null || !!sp.b;

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Revenue &amp; profit</h1>
          <p className="muted" style={{ margin: 0 }}>
            What clients are charged for each stream, the talent fee paid for it, and the agency fee left. Visible only to {viewers.length === 1 ? viewers[0] : viewers.slice(0, -1).join(', ') + ' and ' + viewers.slice(-1)}.
          </p>
        </div>
      </div>
      <Flash sp={sp} />

      <div className="tabs" role="tablist" aria-label="Revenue view">
        <Link href="/admin/revenue" className={tab === 'overview' ? 'on' : ''} role="tab" aria-selected={tab === 'overview'}>Overview</Link>
        <Link href="/admin/revenue?tab=rates" className={tab === 'rates' ? 'on' : ''} role="tab" aria-selected={tab === 'rates'}>Client rates{rates.length ? ` (${rateRows.length})` : ''}</Link>
      </div>

      {tab === 'rates' ? (<>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Client rates</h2>
          <p className="small muted" style={{ marginTop: 0 }}>
            What each client is charged, with the talent rate from Payment rates beside it and the agency&rsquo;s share (charged &minus; talent).
            {rates.length ? <> Imported {lastImport ? fmtDateTime(lastImport) : ''}; stored in the app&rsquo;s database and visible only on this page.</> : ' Not imported yet.'}
          </p>
          {rates.length > 0 && <ClientRatesTable rows={rateTable} colors={colors} />}
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Import client rates</h2>
          <p className="small muted">
            Download the revenue sheet as Excel (File &gt; Download &gt; .xlsx) and upload it here. The newest dated &ldquo;_Reference&rdquo; tab is read
            (e.g. 150726_Reference): <strong>Total Base</strong> per hour and <strong>Total Comms</strong> on GMV are what the client is charged
            (for Exception rates, the TikTok and Shopee percentages). Importing replaces all client rates.
          </p>
          <form action={importClientRates} className="inline" style={{ flexWrap: 'wrap' }}>
            <input type="file" name="file" accept=".xlsx" required />
            <button type="submit" className="primary">Import client rates</button>
          </form>
        </div>
      </>) : (<>
      {!rates.length && <div className="notice warn slim">No client rates yet. <Link href="/admin/revenue?tab=rates">Import them</Link> to see revenue and agency fees.</div>}

      <form className="sales-filters" action="/admin/revenue">
        <select name="y" defaultValue={year ?? ''} aria-label="Year"><option value="">All years</option>{years.map(y => <option key={y} value={y}>{y}</option>)}</select>
        <label className="inline small">Months
          <select name="mf" defaultValue={sp.mf || ''} aria-label="From month"><option value="">Jan</option>{MONTH_NAMES.map((n, i) => <option key={i} value={i}>{n.slice(0, 3)}</option>)}</select>
          to
          <select name="mt" defaultValue={sp.mt || ''} aria-label="To month"><option value="">Dec</option>{MONTH_NAMES.map((n, i) => <option key={i} value={i}>{n.slice(0, 3)}</option>)}</select>
        </label>
        <select name="b" defaultValue={sp.b || ''} aria-label="Client"><option value="">All clients</option>{allBrands.map(b => <option key={b}>{b}</option>)}</select>
        <button type="submit" className="primary">Apply</button>
        {filtered && <Link href="/admin/revenue" className="small">Clear filters</Link>}
      </form>

      <div className="kpis">
        <div className="kpi"><div className="lab">Charged to clients</div><div className="v">{money(tot.rev)}</div><div className="s">revenue &middot; {pct(tot.rev, tot.gmv)} of GMV</div></div>
        <div className="kpi"><div className="lab">Talent fees</div><div className="v">{money(pricedFee)}</div><div className="s">{pct(pricedFee, tot.rev)} of what&rsquo;s charged</div></div>
        <div className="kpi tip" data-tip={'Agency fees = charged to client \u2212 talent fees (the gross profit).\nMargin = agency fees \u00f7 charged to client (agency + talent fees).'}><div className="lab">Agency fees</div><div className={'v ' + (profit >= 0 ? 'ok' : 'bad')}>{money(profit)}</div><div className="s">{pct(profit, tot.rev)} margin</div></div>
        <div className="kpi"><div className="lab">Agency fees per hour</div><div className="v">{money(priced.length ? profit / priced.reduce((a, x) => a + x.s.hours, 0) : 0)}</div><div className="s">{r1(tot.hours)} h &middot; {tot.streams} streams</div></div>
        <div className="kpi"><div className="lab">GMV</div><div className="v">{money(tot.gmv)}</div><div className="s">across the streams counted</div></div>
      </div>
      {(missing.size > 0 || notEntered > 0 || noFee.size > 0) && (
        <div className="notice info slim">
          {notEntered > 0 && <>{notEntered} past stream{notEntered === 1 ? ' has' : 's have'} no sales entered yet, so {notEntered === 1 ? "it isn't" : "they aren't"} counted. </>}
          {missing.size > 0 && <>{tot.missing - [...noFee.values()].reduce((a, n) => a + n, 0)} stream{tot.missing - [...noFee.values()].reduce((a, n) => a + n, 0) === 1 ? ' has' : 's have'} no client rate, so {tot.missing === 1 ? 'it is' : 'they are'} left out: {[...missing.entries()].map(([k, n]) => `${k} (${n})`).join(', ')}. </>}
          {noFee.size > 0 && <>No talent rate applies on the date of {[...noFee.values()].reduce((a, n) => a + n, 0)} stream{[...noFee.values()].reduce((a, n) => a + n, 0) === 1 ? '' : 's'}, so {[...noFee.values()].reduce((a, n) => a + n, 0) === 1 ? 'it is' : 'they are'} left out too (check Payment rates): {[...noFee.entries()].map(([k, n]) => `${k} (${n})`).join(', ')}.</>}
        </div>
      )}

      {!rows.length ? <div className="card"><p style={{ margin: 0 }}>No streams with sales match. Enter sales on the Earnings pages, or widen the filters.</p></div> : (<>
        <div className="grid2">
          <div className="card">
            <h2 style={{ marginTop: 0 }}>By month</h2>
            <BarChart label="Charged to clients by month: talent fees and agency fees"
              series={[{ name: 'Talent fees', color: 'var(--chart-one)' }, { name: 'Agency fees', color: 'var(--chart-tt)' }]}
              data={months.map(ym => { const a = byMonth.get(ym)!; return { label: mLabel(ym), values: [a.pfee, Math.max(0, a.rev - a.pfee)],
                tip: `${MONTH_NAMES[ym % 12]} ${Math.floor(ym / 12)}\nCharged ${money(a.rev)}\nTalent fees ${money(a.pfee)}\nAgency fees ${money(a.rev - a.pfee)} (${pct(a.rev - a.pfee, a.rev)} margin)` }; })} />
          </div>
          <div className="card">
            <h2 style={{ marginTop: 0 }}>Agency fees by client</h2>
            <BarChart label="Agency fees by client" series={[{ name: 'Agency fees', color: 'var(--chart-tt)' }]}
              data={brandRows.slice(0, 10).map(([b, a]) => ({ label: b.length > 10 ? b.slice(0, 9) + '…' : b, values: [Math.max(0, a.rev - a.pfee)],
                tip: `${b}\nCharged ${money(a.rev)}\nAgency fees ${money(a.rev - a.pfee)} (${pct(a.rev - a.pfee, a.rev)} margin)` }))} />
          </div>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Month on month</h2>
          <SortTable initial={{ col: 0, dir: 'asc' }}
            cols={[{ label: 'Month' }, { label: 'Streams', num: true }, { label: 'Hours', num: true }, { label: 'GMV', num: true }, { label: 'Charged', num: true, tip: 'Total charged to the client (talent + agency fees)' },
              { label: 'Talent fees', num: true }, { label: 'Agency fees', num: true, tip: 'Charged \u2212 talent fees' }, { label: 'Margin', num: true, tip: 'Agency fees \u00f7 charged (agency + talent fees)' }, { label: 'Agency / hour', num: true }]}
            rows={months.map(ym => { const a = byMonth.get(ym)!; const p = a.rev - a.pfee; return {
              key: String(ym), sort: [ym, a.streams, a.hours, a.gmv, a.rev, a.pfee, p, a.rev ? p / a.rev : 0, a.phours ? p / a.phours : 0],
              cells: [mLabel(ym), a.streams, r1(a.hours), money(a.gmv), money(a.rev), money(a.pfee), <strong key="p">{money(p)}</strong>, pct(p, a.rev), money(a.phours ? p / a.phours : 0)] }; })} />
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>By client</h2>
          <SortTable initial={{ col: 4, dir: 'desc' }}
            cols={[{ label: 'Client' }, { label: 'Streams', num: true }, { label: 'Hours', num: true }, { label: 'GMV', num: true }, { label: 'Charged', num: true, tip: 'Total charged to the client (talent + agency fees)' },
              { label: 'Talent fees', num: true }, { label: 'Agency fees', num: true, tip: 'Charged \u2212 talent fees' }, { label: 'Margin', num: true, tip: 'Agency fees \u00f7 charged (agency + talent fees)' }, { label: 'Agency / hour', num: true }, { label: 'Share of agency fees', num: true }]}
            rows={brandRows.map(([b, a]) => { const p = a.rev - a.pfee; return {
              key: b, sort: [b, a.streams, a.hours, a.gmv, a.rev, a.pfee, p, a.rev ? p / a.rev : 0, a.phours ? p / a.phours : 0, profit ? p / profit : 0],
              cells: [<Link key="b" href={`/admin/revenue?${new URLSearchParams({ ...(year != null ? { y: String(year) } : {}), b })}`}><BrandPill brand={b} color={colors[b]} /></Link>,
                a.streams, r1(a.hours), money(a.gmv), money(a.rev), money(a.pfee), <strong key="p">{money(p)}</strong>, pct(p, a.rev), money(a.phours ? p / a.phours : 0), pct(p, profit)]
                .map((c, i) => (i === 4 && a.missing ? <span key="r" className="tip" data-tip={`${a.missing} stream${a.missing === 1 ? '' : 's'} with no client rate left out`}>{c} *</span> : c)) }; })} />
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Agency fees by client and month</h2>
          <div className="table-wrap">
            <table className="compact canc-grid">
              <thead><tr><th>Client</th>{months.map(ym => <th key={ym} className="num">{mLabel(ym)}</th>)}<th className="num">Total</th></tr></thead>
              <tbody>
                {brandRows.map(([b, a]) => (
                  <tr key={b}>
                    <td className="nw"><BrandPill brand={b} color={colors[b]} /></td>
                    {months.map(ym => { const c = grid.get(b)?.get(ym); return (
                      <td key={ym} className={'num' + (c ? '' : ' zero')}>{c ? <span className="tip" data-tip={`Charged ${money(c.rev)}\nTalent fees ${money(c.pfee)}\nMargin ${pct(c.rev - c.pfee, c.rev)}`}>{money(c.rev - c.pfee)}</span> : '—'}</td>
                    ); })}
                    <td className="num"><strong>{money(a.rev - a.pfee)}</strong></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
      </>)}
      <p className="small muted">
        Charged = Total Base &times; hours (doubled for a stream on both platforms under a Dual rate) + Total Comms &times; GMV, using the same rate version as the talent fee.
        Agency fees = charged &minus; talent fee; margin = agency fees &divide; charged (agency + talent fees). Streams count once they have sales entered. Other costs (staff, rooms, devices) aren&rsquo;t included.
      </p>
      </>)}
    </>
  );
}

import Link from 'next/link';
import { requireRevenueViewer, revenueViewers } from '@/lib/revenueAccess';
import { loadAnalysis, analysisYears, type AStream } from '@/lib/analysis';
import { loadBrandColors } from '@/lib/brandPalette';
import { query } from '@/lib/db';
import { money } from '@/lib/earnings';
import { MONTH_NAMES, fmtDate, fmtDateTime } from '@/lib/format';
import { asRate, clientCharge, type ClientRate } from '@/lib/revenue';
import { importClientRates } from '../actions';
import SortTable from '@/components/SortTable';
import BrandPill from '@/components/BrandPill';
import BarChart from '@/components/BarChart';
import LineChart from '@/components/LineChart';
import MultiFilter from '@/components/MultiFilter';
import { splitMulti } from '@/lib/multi';
import Flash from '@/components/Flash';
import ClientRatesTable, { type ClientRateRow } from '@/components/ClientRatesTable';
import { loadRates } from '@/lib/rates';

export const dynamic = 'force-dynamic';

type SP = { y?: string; mf?: string; mt?: string; b?: string; tab?: string; ok?: string; bad?: string; ar?: string; acm?: string; apm?: string; gb?: string; gs?: string };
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

  /* ---- Daily agency fees: last 7 / 14 / 30 days or last month (each vs the period before), or month vs month ---- */
  // Uses every year (not the year/month filters above) and the client filter.
  const pool = year == null ? streams : await loadAnalysis(years, today);
  const daily = new Map<string, { fee: number; n: number }>();
  for (const st of pool) {
    if (!st.entered || !st.feeKnown || (sp.b && st.brand !== sp.b)) continue;
    const c = clientCharge(rates, st, st.rateLabel);
    if (c.revenue == null) continue;
    const d = daily.get(st.date) ?? { fee: 0, n: 0 };
    d.fee += c.revenue - st.fee; d.n++; daily.set(st.date, d);
  }
  const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
  const daysIn = (y: number, m: number) => new Date(Date.UTC(y, m + 1, 0)).getUTCDate();
  const isoOf = (y: number, m: number, d: number) => `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  const ar = ['7', '14', '30', 'lm', 'mm'].includes(sp.ar || '') ? sp.ar! : '30';
  const ty = Number(today.slice(0, 4)), tm = Number(today.slice(5, 7)) - 1;
  const ymParse = (v: string | undefined) => { const m = /^(\d{4})-(\d{2})$/.exec(v || ''); return m ? { y: Number(m[1]), m: Number(m[2]) - 1 } : null; };
  const lastM = tm === 0 ? { y: ty - 1, m: 11 } : { y: ty, m: tm - 1 };
  const acm = ymParse(sp.acm) ?? { y: ty, m: tm };
  const apm = ymParse(sp.apm) ?? (acm.m === 0 ? { y: acm.y - 1, m: 11 } : { y: acm.y, m: acm.m - 1 });
  // Two lists of dates: the period shown and the one it's compared with (same length, day by day).
  let curDates: string[], prevDates: string[], curName: string, prevName: string, xLabels: string[];
  const mName = (x: { y: number; m: number }) => `${MONTH_NAMES[x.m]} ${x.y}`;
  if (ar === 'lm' || ar === 'mm') {
    const a = ar === 'lm' ? lastM : acm, b = ar === 'lm' ? (lastM.m === 0 ? { y: lastM.y - 1, m: 11 } : { y: lastM.y, m: lastM.m - 1 }) : apm;
    const n = Math.max(daysIn(a.y, a.m), daysIn(b.y, b.m));
    curDates = Array.from({ length: n }, (_, i) => i < daysIn(a.y, a.m) ? isoOf(a.y, a.m, i + 1) : '');
    prevDates = Array.from({ length: n }, (_, i) => i < daysIn(b.y, b.m) ? isoOf(b.y, b.m, i + 1) : '');
    curName = mName(a); prevName = mName(b); xLabels = curDates.map((_, i) => String(i + 1));
  } else {
    const n = Number(ar);
    curDates = Array.from({ length: n }, (_, i) => addDays(today, i - n + 1));
    prevDates = curDates.map(d => addDays(d, -n));
    curName = `Last ${n} days`; prevName = `The ${n} days before`;
    xLabels = curDates.map(d => `${Number(d.slice(8, 10))} ${MONTH_NAMES[Number(d.slice(5, 7)) - 1].slice(0, 3)}`);
  }
  const val = (d: string) => (!d || d > today ? null : daily.get(d)?.fee ?? 0);
  const curVals = curDates.map(val), prevVals = prevDates.map(val);
  const sum = (v: (number | null)[]) => v.reduce<number>((a, x) => a + (x ?? 0), 0);
  // Month in progress: compare only the days that have happened in both.
  const upTo = curVals.reduce<number>((a, v, i) => (v != null ? i + 1 : a), 0);
  const curTot = sum(curVals.slice(0, upTo)), prevTot = sum(prevVals.slice(0, upTo));
  const chg = prevTot ? Math.round(((curTot - prevTot) / Math.abs(prevTot)) * 100) : null;
  const dayTip = (d: string, v: number | null) => !d ? 'no such day' : v == null ? `${fmtDate(d)}: not yet` : `${fmtDate(d)}: ${money(v)} (${daily.get(d)?.n ?? 0} stream${daily.get(d)?.n === 1 ? '' : 's'})`;
  const afTips = curDates.map((d, i) => `${curName}\n${dayTip(d, curVals[i])}\n${prevName}\n${dayTip(prevDates[i], prevVals[i])}`);
  const monthOpts: { y: number; m: number }[] = [];
  for (const y of [...years].sort((a, b) => b - a)) for (let m = 11; m >= 0; m--) if (y < ty || (y === ty && m <= tm)) monthOpts.push({ y, m });
  const ymKey = (x: { y: number; m: number }) => `${x.y}-${String(x.m + 1).padStart(2, '0')}`;
  /* ---- By month chart: its own brand pick and which measures to show ---- */
  const chartBrandOpts = [...new Set(rows.map(x => x.s.brand))].sort((a, b) => a.localeCompare(b));
  const gb = splitMulti(sp.gb).filter(b => chartBrandOpts.includes(b));
  const GS = ['talent', 'agency', 'margin'] as const;
  const gsPicked = splitMulti(sp.gs).filter(x => (GS as readonly string[]).includes(x));
  const gs = new Set<string>(gsPicked.length ? gsPicked : GS);
  const chartMonth = new Map<number, { rev: number; pfee: number }>();
  for (const x of rows) {
    if (x.revenue == null || (gb.length && !gb.includes(x.s.brand))) continue;
    const ym = ymOf(x.s), c = chartMonth.get(ym) ?? { rev: 0, pfee: 0 };
    c.rev += x.revenue; c.pfee += x.s.fee; chartMonth.set(ym, c);
  }
  const chartMonths = [...chartMonth.keys()].sort((a, b) => a - b);
  const gsLink = (k: string | null) => {
    // From All, a pill shows just that one; after that pills toggle on and off.
    const next = k == null ? [] : gs.size === GS.length ? [k] : gs.has(k) ? [...gs].filter(x => x !== k) : [...gs, k];
    const v = !next.length || next.length === GS.length ? null : GS.filter(x => next.includes(x)).join('|');
    const u = new URLSearchParams();
    for (const [kk, vv] of Object.entries({ ...sp, gs: v })) if (vv && !['ok', 'bad'].includes(kk)) u.set(kk, vv);
    return '/admin/revenue' + (u.toString() ? '?' + u : '') + '#by-month';
  };
  const link = (patch: Record<string, string | null>) => {
    const u = new URLSearchParams();
    for (const [k, v] of Object.entries({ ...sp, ...patch })) if (v && !['ok', 'bad'].includes(k)) u.set(k, v);
    return '/admin/revenue' + (u.toString() ? '?' + u : '') + '#agency-daily';
  };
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
        <div className="card">
          <div className="chart-head" id="by-month">
            <h2 style={{ margin: 0 }}>By month</h2>
            <form action="/admin/revenue#by-month" className="inline chart-opts">
              {Object.entries(sp).filter(([k, v]) => v && !['gb', 'ok', 'bad'].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v as string} />)}
              <MultiFilter name="gb" label="Brands in the chart" allLabel="All brands" noun="brands" options={chartBrandOpts.map(b => ({ value: b, label: b }))} value={gb} />
            </form>
            <div className="seg pills" role="group" aria-label="Show">
              <Link href={gsLink(null)} className={gs.size === GS.length ? 'on' : ''}>All</Link>
              {([['talent', 'Talent fees'], ['agency', 'Agency fees'], ['margin', 'Margin']] as const).map(([k, l]) => (
                <Link key={k} href={gsLink(k)} className={gs.has(k) && gs.size < GS.length ? 'on' : ''} aria-pressed={gs.has(k) && gs.size < GS.length}>{gs.has(k) && gs.size < GS.length ? '\u2713 ' : ''}{l}</Link>
              ))}
            </div>
          </div>
          <BarChart label="Charged to clients by month" width={1000} height={240}
            series={[...(gs.has('talent') ? [{ name: 'Talent fees', color: 'var(--chart-one)' }] : []), ...(gs.has('agency') ? [{ name: 'Agency fees', color: 'var(--chart-tt)' }] : [])]}
            line={gs.has('margin') ? { name: 'Margin', color: 'var(--text-primary)', percent: true, values: chartMonths.map(ym => { const a = chartMonth.get(ym)!; return a.rev ? ((a.rev - a.pfee) / a.rev) * 100 : null; }) } : undefined}
            data={chartMonths.map(ym => { const a = chartMonth.get(ym)!; return { label: mLabel(ym),
              values: [...(gs.has('talent') ? [a.pfee] : []), ...(gs.has('agency') ? [Math.max(0, a.rev - a.pfee)] : [])],
              tip: `${MONTH_NAMES[ym % 12]} ${Math.floor(ym / 12)}${gb.length ? ' \u00b7 ' + (gb.length === 1 ? gb[0] : gb.length + ' brands') : ''}\nCharged ${money(a.rev)}\nTalent fees ${money(a.pfee)}\nAgency fees ${money(a.rev - a.pfee)} (${pct(a.rev - a.pfee, a.rev)} margin)` }; })} />
          {!chartMonths.length && <p className="small muted">No streams with a client rate for these brands.</p>}
        </div>

        <div className="card" id="agency-daily">
          <h2 style={{ marginTop: 0 }}>Daily agency fees: {curName} vs {prevName}</h2>
          <p className="small muted" style={{ margin: '0 0 8px' }}>Agency fees (charged &minus; talent fees) per day{sp.b ? ` for ${sp.b}` : ''}, with the period it&rsquo;s compared with dashed. Uses the client filter, not the year or month filters. Hover a day for both.</p>
          <div className="trend-controls">
            <div className="seg" role="tablist" aria-label="Period">
              {([['7', 'Last 7 days'], ['14', 'Last 14 days'], ['30', 'Last 30 days'], ['lm', 'Last month'], ['mm', 'Month vs month']] as const).map(([k, l]) => (
                <Link key={k} href={link({ ar: k === '30' ? null : k })} className={ar === k ? 'on' : ''}>{l}</Link>
              ))}
            </div>
            {ar === 'mm' && (
              <form className="inline trend-months" action="/admin/revenue#agency-daily">
                {Object.entries(sp).filter(([k, v]) => v && !['acm', 'apm', 'ok', 'bad'].includes(k)).map(([k, v]) => <input key={k} type="hidden" name={k} value={v as string} />)}
                <label className="small">Month
                  <select name="acm" defaultValue={ymKey(acm)} aria-label="Month">{monthOpts.map(m => <option key={ymKey(m)} value={ymKey(m)}>{mName(m)}</option>)}</select>
                </label>
                <label className="small">compared with
                  <select name="apm" defaultValue={ymKey(apm)} aria-label="Compare with month">{monthOpts.map(m => <option key={ymKey(m)} value={ymKey(m)}>{mName(m)}</option>)}</select>
                </label>
                <button type="submit">Compare</button>
              </form>
            )}
          </div>
          <p className="trend-mtd">
            <strong>{upTo < curDates.filter(Boolean).length ? `So far (first ${upTo} day${upTo === 1 ? '' : 's'})` : 'Total'}:</strong>{' '}
            {curName} {money(curTot)} vs {prevName} {money(prevTot)}
            {chg != null && <span className={'trend-chg ' + (chg >= 0 ? 'up' : 'down')}> {chg >= 0 ? '\u25B2' : '\u25BC'} {Math.abs(chg)}%</span>}
          </p>
          <LineChart label={`Daily agency fees ${curName} vs ${prevName}`} labels={xLabels} tips={afTips}
            series={[
              { name: curName, color: '#2563eb', values: curVals },
              { name: prevName, color: '#d97706', values: prevVals, dashed: true },
            ]} />
          <p className="small muted" style={{ margin: '6px 0 0' }}>Streams count once their sales are entered, so recent days can show $0 until they are.</p>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Month on month</h2>
          <div className="table-scroll">
          <SortTable initial={{ col: 0, dir: 'asc' }}
            cols={[{ label: 'Month' }, { label: 'Streams', num: true }, { label: 'Hours', num: true }, { label: 'GMV', num: true }, { label: 'Charged', num: true, tip: 'Total charged to the client (talent + agency fees)' },
              { label: 'Talent fees', num: true }, { label: 'Agency fees', num: true, tip: 'Charged \u2212 talent fees' }, { label: 'Margin', num: true, tip: 'Agency fees \u00f7 charged (agency + talent fees)' }, { label: 'Agency / hour', num: true }]}
            rows={months.map(ym => { const a = byMonth.get(ym)!; const p = a.rev - a.pfee; return {
              key: String(ym), sort: [ym, a.streams, a.hours, a.gmv, a.rev, a.pfee, p, a.rev ? p / a.rev : 0, a.phours ? p / a.phours : 0],
              cells: [mLabel(ym), a.streams, r1(a.hours), money(a.gmv), money(a.rev), money(a.pfee), <strong key="p">{money(p)}</strong>, pct(p, a.rev), money(a.phours ? p / a.phours : 0)] }; })} />
          </div>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>By client</h2>
          <div className="table-scroll">
          <SortTable initial={{ col: 4, dir: 'desc' }}
            cols={[{ label: 'Client' }, { label: 'Streams', num: true }, { label: 'Hours', num: true }, { label: 'GMV', num: true }, { label: 'Charged', num: true, tip: 'Total charged to the client (talent + agency fees)' },
              { label: 'Talent fees', num: true }, { label: 'Agency fees', num: true, tip: 'Charged \u2212 talent fees' }, { label: 'Margin', num: true, tip: 'Agency fees \u00f7 charged (agency + talent fees)' }, { label: 'Agency / hour', num: true }, { label: 'Share of agency fees', num: true }]}
            rows={brandRows.map(([b, a]) => { const p = a.rev - a.pfee; return {
              key: b, sort: [b, a.streams, a.hours, a.gmv, a.rev, a.pfee, p, a.rev ? p / a.rev : 0, a.phours ? p / a.phours : 0, profit ? p / profit : 0],
              cells: [<Link key="b" href={`/admin/revenue?${new URLSearchParams({ ...(year != null ? { y: String(year) } : {}), b })}`}><BrandPill brand={b} color={colors[b]} /></Link>,
                a.streams, r1(a.hours), money(a.gmv), money(a.rev), money(a.pfee), <strong key="p">{money(p)}</strong>, pct(p, a.rev), money(a.phours ? p / a.phours : 0), pct(p, profit)]
                .map((c, i) => (i === 4 && a.missing ? <span key="r" className="tip" data-tip={`${a.missing} stream${a.missing === 1 ? '' : 's'} with no client rate left out`}>{c} *</span> : c)) }; })} />
          </div>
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

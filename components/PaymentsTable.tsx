'use client';

import { Fragment, useEffect, useRef, useState } from 'react';
import Link from 'next/link';
import { money } from '@/lib/earnings';
import { fmtRange } from '@/lib/format';
import BrandPill from './BrandPill';
import PlatformTag from './PlatformTag';

export interface PTotals { streams: number; hours: number; gmv: number; fee: number; paid: number; due: number; awaiting: number }
export interface PLine {
  dateLabel: string; start_min: number; end_min: number; platform: string; period: string; coHosts: string[];
  href: string | null;
  /** Sales left over from a stream that has since changed (time, platform, brand or host): may be counted twice. */
  orphan: boolean;
  hours: number; gmv: number | null; fee: number | null; state: 'paid' | 'due' | 'awaiting' | 'nofee'; payStatus: string; exception: string | null;
}
export interface PHost { host: string; t: PTotals; lines: PLine[] }
export interface PBrand { brand: string; color?: string; t: PTotals; hosts: PHost[] }

const r1 = (x: number) => Math.round(x * 10) / 10;
type SortKey = 'name' | 'streams' | 'hours' | 'gmv' | 'fee' | 'paid' | 'due' | 'awaiting';
const COLS: { k: SortKey; label: string; tip?: string }[] = [
  { k: 'streams', label: 'Streams' }, { k: 'hours', label: 'Hours' }, { k: 'gmv', label: 'GMV' }, { k: 'fee', label: 'Talent fee' },
  { k: 'paid', label: 'Paid' }, { k: 'due', label: 'Still to pay' },
  { k: 'awaiting', label: 'Awaiting sales', tip: "Streams that have happened but have no sales entered yet, so their fee isn't worked out." },
];
const STATE_LABEL = { paid: 'Paid', due: 'To pay', awaiting: 'Sales not entered', nofee: 'No fee' } as const;
const STATE_CLASS = { paid: 'ok', due: 'warn', awaiting: '', nofee: 'bad' } as const;

/**
 * Month > Brand > Host: each brand (collapsible) with its hosts A to Z; a host opens to show their streams.
 * The header row stays put while scrolling. "Mark paid" sets that host's unpaid streams for the brand to Paid.
 */
export default function PaymentsTable({ brands, monthId, returnTo, markPaid }: {
  brands: PBrand[]; monthId: number; returnTo: string; markPaid: (f: FormData) => Promise<void>;
}) {
  const [closed, setClosed] = useState<Set<string>>(new Set());
  const [open, setOpen] = useState<Set<string>>(new Set());
  const toggle = (set: Set<string>, k: string, fn: (s: Set<string>) => void) => { const n = new Set(set); if (n.has(k)) n.delete(k); else n.add(k); fn(n); };
  const [sort, setSort] = useState<{ k: SortKey; dir: 1 | -1 }>({ k: 'name', dir: 1 });
  const sortBy = (k: SortKey) => setSort(p => p.k === k ? { k, dir: p.dir === 1 ? -1 : 1 } : { k, dir: k === 'name' ? 1 : -1 });
  // Brands, the hosts under each, and a host's streams all follow the chosen column (names A to Z by default).
  const cmp = <T,>(name: (x: T) => string, t: (x: T) => PTotals) => (a: T, b: T) =>
    sort.k === 'name' ? sort.dir * name(a).localeCompare(name(b), undefined, { sensitivity: 'base' })
      : sort.dir * (t(a)[sort.k] - t(b)[sort.k]) || name(a).localeCompare(name(b), undefined, { sensitivity: 'base' });
  const lineVal = (l: PLine) => sort.k === 'gmv' ? l.gmv ?? -1 : sort.k === 'fee' || sort.k === 'paid' || sort.k === 'due' ? l.fee ?? -1 : sort.k === 'hours' ? l.hours : 0;
  const sorted = [...brands].sort(cmp(b => b.brand, b => b.t)).map(b => ({
    ...b, hosts: [...b.hosts].sort(cmp(h => h.host, h => h.t))
      .map(h => ({ ...h, lines: sort.k === 'name' || sort.k === 'streams' || sort.k === 'awaiting' ? h.lines : [...h.lines].sort((x, y) => sort.dir * (lineVal(x) - lineVal(y))) })),
  }));
  const sortBtn = (k: SortKey, label: string) => (
    <button type="button" className={'th-sort' + (sort.k === k ? ' on' : '')} onClick={() => sortBy(k)}>
      {label}<span className="arrow">{sort.k === k ? (sort.dir === 1 ? ' ▲' : ' ▼') : ' ⇅'}</span>
    </button>
  );
  const allClosed = brands.length > 0 && brands.every(b => closed.has(b.brand));

  // Remember the view (sort, collapsed brands, opened hosts, scroll) for this browser tab, so coming back
  // from the Sales tab puts you where you were.
  const wrap = useRef<HTMLDivElement>(null);
  const loaded = useRef(false);
  useEffect(() => {
    try {
      const v = JSON.parse(sessionStorage.getItem('payments-view') || 'null');
      if (v) { if (v.sort) setSort(v.sort); setClosed(new Set(v.closed || [])); setOpen(new Set(v.open || []));
        requestAnimationFrame(() => { if (wrap.current) wrap.current.scrollTop = v.scroll || 0; if (v.pageY) window.scrollTo(0, v.pageY); }); }
    } catch { /* ignore */ }
    loaded.current = true;
  }, []);
  const save = () => {
    if (!loaded.current) return;
    sessionStorage.setItem('payments-view', JSON.stringify({ sort, closed: [...closed], open: [...open], scroll: wrap.current?.scrollTop || 0, pageY: window.scrollY }));
  };
  useEffect(save, [sort, closed, open]);
  const remember = () => { save(); sessionStorage.setItem('payments-return', window.location.pathname + window.location.search); };

  const nums = (t: PTotals) => <>
    <td className="num">{t.streams}</td>
    <td className="num">{r1(t.hours)}</td>
    <td className="num">{money(t.gmv)}</td>
    <td className="num"><strong>{money(t.fee)}</strong></td>
    <td className="num">{t.paid ? money(t.paid) : <span className="muted">—</span>}</td>
    <td className="num">{t.due ? <strong className="warn-text">{money(t.due)}</strong> : <span className="muted">—</span>}</td>
    <td className="num">{t.awaiting ? <span className="badge">{t.awaiting}</span> : <span className="muted">—</span>}</td>
  </>;
  const payBtn = (host: string, brand: string, t: PTotals) => t.due > 0 ? (
    <form action={markPaid} onSubmit={e => { if (!confirm(`Mark ${host}'s unpaid ${brand} streams (${money(t.due)}) as Paid?${'\n'}A stream shared with another host is marked Paid for both.`)) e.preventDefault(); }}>
      <input type="hidden" name="monthId" value={monthId} /><input type="hidden" name="host" value={host} />
      <input type="hidden" name="brand" value={brand} /><input type="hidden" name="returnTo" value={returnTo} />
      <button type="submit" className="link small">Mark paid</button>
    </form>
  ) : null;

  return (
    <>
      <div className="pay-tools">
        <button type="button" className="link small" onClick={() => setClosed(allClosed ? new Set() : new Set(brands.map(b => b.brand)))}>{allClosed ? 'Expand all brands' : 'Collapse all brands'}</button>
        <button type="button" className="link small" onClick={() => setOpen(open.size ? new Set() : new Set(brands.flatMap(b => b.hosts.map(h => b.brand + '|' + h.host))))}>{open.size ? 'Hide all streams' : 'Show all streams'}</button>
      </div>
      <div className="table-wrap sticky-matrix pay-table" ref={wrap} onScroll={save}>
        <table className="compact">
          <thead><tr>
            <th aria-sort={sort.k === 'name' ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>{sortBtn('name', 'Brand / host')}</th>
            {COLS.map(c => (
              <th key={c.k} className={'num' + (c.tip ? ' tip' : '')} data-tip={c.tip}
                aria-sort={sort.k === c.k ? (sort.dir === 1 ? 'ascending' : 'descending') : undefined}>{sortBtn(c.k, c.label)}</th>
            ))}
            <th />
          </tr></thead>
          <tbody>
            {sorted.map(b => {
              const isClosed = closed.has(b.brand);
              return (
                <Fragment key={b.brand}>
                  <tr className="group-row pay-brand" onClick={() => toggle(closed, b.brand, setClosed)}>
                    <td><span className="caret" aria-hidden>{isClosed ? '▸' : '▾'}</span> <BrandPill brand={b.brand} color={b.color} /> <span className="small muted">{b.hosts.length} host{b.hosts.length === 1 ? '' : 's'}</span></td>
                    {nums(b.t)}<td />
                  </tr>
                  {!isClosed && b.hosts.map(h => {
                    const k = b.brand + '|' + h.host, isOpen = open.has(k);
                    return (
                      <Fragment key={k}>
                        <tr className="pay-host">
                          <td style={{ paddingLeft: 30 }}>
                            <button type="button" className="link pay-host-btn" onClick={() => toggle(open, k, setOpen)} aria-expanded={isOpen}>
                              <span className="caret" aria-hidden>{isOpen ? '▾' : '▸'}</span> {h.host}
                            </button>
                          </td>
                          {nums(h.t)}<td>{payBtn(h.host, b.brand, h.t)}</td>
                        </tr>
                        {isOpen && h.lines.map((l, i) => (
                          <tr key={k + i} className="pay-line">
                            <td style={{ paddingLeft: 56 }} className="nw">
                              {l.href ? <Link href={l.href} className="pay-stream-link" title="Open this stream on the Sales tab" onClick={remember}>{l.dateLabel} <span className="muted">{fmtRange(l.start_min, l.end_min)}</span></Link>
                                : <>{l.dateLabel} <span className="muted">{fmtRange(l.start_min, l.end_min)}</span></>}
                              {' '}<PlatformTag platform={l.platform} short />{l.period === 'MEGA' && <span className="badge mega">Mega</span>}
                              {l.coHosts.length > 0 && <span className="small muted"> with {l.coHosts.join(', ')}</span>}
                              {l.orphan && <span className="badge bad tip" data-tip={'Not in the published schedule: these sales were entered before the stream was changed (time, platform, brand or host).\nIt may be counted twice. Click to review it on the Sales tab and remove it if it\'s a duplicate.'}> Not in schedule</span>}</td>
                            <td className="num">1</td>
                            <td className="num">{r1(l.hours)}</td>
                            <td className="num">{l.gmv == null ? '—' : money(l.gmv)}</td>
                            <td className="num">{l.fee == null ? '—' : money(l.fee)}{l.exception != null && <span className="rec-mark fx-mark tip" data-tip={`Fee exception${l.exception ? ': ' + l.exception : ''}`}>ex</span>}</td>
                            <td colSpan={3}><span className={'badge ' + STATE_CLASS[l.state]}>{STATE_LABEL[l.state]}</span>{l.payStatus && l.state !== 'paid' && <span className="small muted"> {l.payStatus}</span>}</td>
                            <td />
                          </tr>
                        ))}
                      </Fragment>
                    );
                  })}
                </Fragment>
              );
            })}
            {!brands.length && <tr><td colSpan={9} className="muted">Nothing to show.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

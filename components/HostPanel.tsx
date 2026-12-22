'use client';

import { useEffect, useMemo, useState } from 'react';

export interface PanelHost { id: number; name: string; max: number | null; submitted: boolean; brands: { name: string; preferred: boolean }[] }
export interface PanelStream { id: number; hostId: number; day: number; start: number; end: number; brand: string; platform: string; confirmed: boolean; room: string }

const FIRST = 10, LAST = 24; // hours shown: 10:00 to midnight
const SPAN = (LAST - FIRST) * 60;
const DOW = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const hhmm = (m: number) => `${String(Math.floor(m / 60) % 24).padStart(2, '0')}:${String(m % 60).padStart(2, '0')}`;

/**
 * Side panel on the schedule list: who is free and what they're already doing, without opening other
 * tabs. "By day" shows every host for one date; "By host" shows one host's whole month. Green hours are
 * ticked as available; coloured blocks are streams in this version.
 */
export default function HostPanel({ year, month, days, hosts, avail, streams, colors, initialDay, salesDays }: {
  year: number; month: number; days: number;
  hosts: PanelHost[];
  /** hostId -> day -> bitmask of available hours (bit h = hour h) */
  avail: Record<number, Record<number, number>>;
  streams: PanelStream[];
  colors: Record<string, string>;
  initialDay: number;
  salesDays: Record<number, string>;
}) {
  const [open, setOpen] = useState(false);
  const [tab, setTab] = useState<'day' | 'host'>('day');
  const [day, setDay] = useState(initialDay);
  const [hostId, setHostId] = useState<number>(hosts[0]?.id ?? 0);
  const [onlyFree, setOnlyFree] = useState(false);
  const [brand, setBrand] = useState('');
  const allBrands = useMemo(() => Object.keys(colors).filter(b => hosts.some(h => h.brands.some(x => x.name === b))), [colors, hosts]);
  const canDo = (h: PanelHost) => !brand || h.brands.some(x => x.name === brand);
  const shownHosts = hosts.filter(canDo);

  // Remember open/closed and the tab for this browser.
  useEffect(() => {
    try {
      const v = JSON.parse(localStorage.getItem('hostPanel') || '{}');
      if (v.open) setOpen(true);
      if (v.tab === 'host' || v.tab === 'day') setTab(v.tab);
      if (v.hostId && hosts.some(h => h.id === v.hostId)) setHostId(v.hostId);
      if (typeof v.brand === 'string') setBrand(v.brand);
    } catch { /* ignore */ }
  }, [hosts]);
  useEffect(() => {
    try { localStorage.setItem('hostPanel', JSON.stringify({ open, tab, hostId, brand })); } catch { /* ignore */ }
    document.body.classList.toggle('host-panel-open', open);
  }, [open, tab, hostId, brand]);
  useEffect(() => () => document.body.classList.remove('host-panel-open'), []);

  const byHostDay = useMemo(() => {
    const m = new Map<string, PanelStream[]>();
    streams.forEach(s => { const k = s.hostId + '|' + s.day; m.set(k, [...(m.get(k) || []), s]); });
    return m;
  }, [streams]);
  const countBy = useMemo(() => {
    const m = new Map<number, number>();
    streams.forEach(s => m.set(s.hostId, (m.get(s.hostId) || 0) + 1));
    return m;
  }, [streams]);
  const freeHours = (hid: number, d: number) => {
    const mask = avail[hid]?.[d] || 0;
    let n = 0;
    for (let h = FIRST; h < LAST; h++) if (mask & (1 << h)) n++;
    return n;
  };
  const label = (d: number) => `${DOW[new Date(Date.UTC(year, month, d)).getUTCDay()]} ${d} ${new Date(Date.UTC(year, month, d)).toLocaleString('en-SG', { month: 'short', timeZone: 'UTC' })}`;

  const Strip = ({ hid, d }: { hid: number; d: number }) => {
    const mask = avail[hid]?.[d] || 0;
    const list = byHostDay.get(hid + '|' + d) || [];
    return (
      <div className="hp-strip">
        {Array.from({ length: LAST - FIRST }, (_, i) => (
          <span key={i} className={'hp-hr' + (mask & (1 << (FIRST + i)) ? ' free' : '')} />
        ))}
        {list.map(s => {
          const a = Math.max(0, s.start - FIRST * 60), b = Math.min(SPAN, s.end - FIRST * 60);
          if (b <= 0 || a >= SPAN) return null;
          const c = colors[s.brand] || '#64748b';
          return (
            <a key={s.id} href={'#s' + s.id} className={'hp-stream' + (s.confirmed ? ' ok' : '')}
              style={{ left: `${(a / SPAN) * 100}%`, width: `${((b - a) / SPAN) * 100}%`, background: c }}
              data-tip={`${hhmm(s.start)}\u2013${hhmm(s.end)} ${s.brand}\n${s.platform}${s.room ? ' \u00b7 ' + s.room : ''} \u00b7 ${s.confirmed ? 'Confirmed' : 'Tentative'}\nClick to jump to the row`}>
              {s.brand}
            </a>
          );
        })}
      </div>
    );
  };
  const Brands = ({ h }: { h: PanelHost }) => (
    <div className="hp-brands">
      {h.brands.length ? h.brands.map(b => (
        <span key={b.name} className={'hp-brand' + (b.name === brand ? ' on' : '')} style={{ '--bc': colors[b.name] || '#64748b' } as React.CSSProperties}
          data-tip={`${h.name}: ${b.preferred ? 'Preferred' : 'Regular'} for ${b.name}`}>{b.preferred ? '\u2605 ' : ''}{b.name}</span>
      )) : <span className="small muted">No brands set</span>}
    </div>
  );
  const Axis = () => (
    <div className="hp-axis">{[10, 12, 14, 16, 18, 20, 22].map(h => <span key={h} style={{ left: `${((h - FIRST) / (LAST - FIRST)) * 100}%` }}>{h}</span>)}</div>
  );

  const dayRows = shownHosts
    .map(h => ({ h, free: freeHours(h.id, day), busy: (byHostDay.get(h.id + '|' + day) || []).length }))
    .filter(r => !onlyFree || r.free > 0)
    .sort((a, b) => (b.free > 0 ? 1 : 0) - (a.free > 0 ? 1 : 0) || b.free - a.free || a.h.name.localeCompare(b.h.name));
  const host = hosts.find(h => h.id === hostId);

  return (
    <>
      <button type="button" className={'hp-tab' + (open ? ' on' : '')} onClick={() => setOpen(o => !o)} aria-expanded={open}>
        {open ? 'Close \u00bb' : '\u00ab Hosts'}
      </button>
      {open && (
        <aside className="host-panel" aria-label="Host availability and schedule">
          <div className="hp-head">
            <div className="tabs-buttons hp-tabs">
              <button type="button" className={tab === 'day' ? 'on' : ''} onClick={() => setTab('day')}>By day</button>
              <button type="button" className={tab === 'host' ? 'on' : ''} onClick={() => setTab('host')}>By host</button>
            </div>
            <button type="button" className="hp-close" onClick={() => setOpen(false)} aria-label="Close">{'\u00d7'}</button>
          </div>
          <p className="small muted hp-legend"><span className="hp-key free" /> available <span className="hp-key" /> not available <span className="hp-key st" /> stream (tick = confirmed)</p>
          <div className="hp-controls">
            <select value={brand} onChange={e => { const b = e.target.value; setBrand(b); const ok = hosts.filter(h => !b || h.brands.some(x => x.name === b)); if (ok.length && !ok.some(h => h.id === hostId)) setHostId(ok[0].id); }} aria-label="Brand">
              <option value="">All brands</option>
              {allBrands.map(b => <option key={b} value={b}>Can stream {b}</option>)}
            </select>
            {brand && <span className="small muted">{shownHosts.length} host{shownHosts.length === 1 ? '' : 's'}</span>}
          </div>

          {tab === 'day' ? (
            <>
              <div className="hp-controls">
                <button type="button" onClick={() => setDay(d => Math.max(1, d - 1))} disabled={day <= 1} aria-label="Previous day">{'\u2039'}</button>
                <select value={day} onChange={e => setDay(Number(e.target.value))} aria-label="Date">
                  {Array.from({ length: days }, (_, i) => i + 1).map(d => <option key={d} value={d}>{label(d)}{salesDays[d] ? ` \u00b7 ${salesDays[d]}` : ''}</option>)}
                </select>
                <button type="button" onClick={() => setDay(d => Math.min(days, d + 1))} disabled={day >= days} aria-label="Next day">{'\u203a'}</button>
                <label className="small"><input type="checkbox" checked={onlyFree} onChange={e => setOnlyFree(e.target.checked)} /> Only available</label>
              </div>
              <Axis />
              <div className="hp-rows">
                {dayRows.map(({ h, free, busy }) => (
                  <div key={h.id} className="hp-row">
                    <button type="button" className="hp-name" onClick={() => { setHostId(h.id); setTab('host'); }} data-tip={`${h.name}: see the whole month`}>
                      {h.name}
                      <span className="muted"> {busy ? `${busy} today \u00b7 ` : ''}{countBy.get(h.id) || 0}{h.max ? `/${h.max}` : ''} this month{!h.submitted ? ' \u00b7 no availability sent' : ''}</span>
                    </button>
                    <Strip hid={h.id} d={day} />
                    <Brands h={h} />
                  </div>
                ))}
                {!dayRows.length && <p className="small muted">{brand ? `No hosts for ${brand}${onlyFree ? ' available' : ''} on this day.` : 'No hosts available on this day.'}</p>}
              </div>
            </>
          ) : (
            <>
              <div className="hp-controls">
                <select value={hostId} onChange={e => setHostId(Number(e.target.value))} aria-label="Host">
                  {(shownHosts.length ? shownHosts : hosts).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}
                </select>
                {host && <Brands h={host} />}
                {host && <span className="small muted">{countBy.get(host.id) || 0}{host.max ? ` of ${host.max}` : ''} streams this month{!host.submitted ? ' \u00b7 no availability sent' : ''}</span>}
              </div>
              <Axis />
              <div className="hp-rows">
                {Array.from({ length: days }, (_, i) => i + 1).map(d => (
                  <div key={d} className={'hp-row' + (d === day ? ' cur' : '')}>
                    <button type="button" className="hp-name day" onClick={() => { setDay(d); setTab('day'); }} data-tip="See every host on this day">
                      {label(d)}{salesDays[d] && <span className="hp-sale">{salesDays[d]}</span>}
                    </button>
                    <Strip hid={hostId} d={d} />
                  </div>
                ))}
              </div>
            </>
          )}
        </aside>
      )}
    </>
  );
}

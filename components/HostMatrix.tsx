'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';
import SortHeader from './SortHeader';

type Level = 'preferred' | 'regular' | 'excluded';

export interface MatrixHost {
  id: number;
  name: string;
  active: boolean;
  login: string | null;
  maxStreams: number | null;
  maxBrandPct: string;
  platforms: string;
  needsSetup: boolean;
  rooms: string[]; // rooms this host can use
}

const LEVEL_LABEL: Record<Level, string> = { preferred: 'P', regular: 'R', excluded: '–' };
const LEVEL_NAME: Record<Level, string> = { preferred: 'Preferred', regular: 'Regular', excluded: 'Excluded (never scheduled)' };

/**
 * Hosts grid with in-place editing: each brand cell and the Status column are dropdowns. Changes
 * are highlighted and saved together with Save (or thrown away with Discard). Headers (and the host column) stay visible while scrolling.
 */
type View = 'brands' | 'rooms' | 'caps';
const VIEWS: { id: View; label: string; icon: string }[] = [
  { id: 'brands', label: 'Brands', icon: 'M4 7h16M4 12h16M4 17h10' },
  { id: 'rooms', label: 'Rooms', icon: 'M4 20V6l8-3 8 3v14M9 20v-5h6v5' },
  { id: 'caps', label: 'Max commitment', icon: 'M4 20h16M7 16V10M12 16V5M17 16v-8' },
];

export default function HostMatrix({ hosts, brands, prefs, rooms, months, sort, dir, view: initialView }: {
  hosts: MatrixHost[];
  rooms: { name: string; status: string }[];
  months: { id: number; label: string; total: number }[];
  view: View;
  brands: { id: number; name: string }[];
  prefs: Record<string, Level>; // "hostId|brandId"
  sort: string;
  dir: 'asc' | 'desc';
}) {
  // Saved values (what the server has) and the edits made since, saved together with Save.
  const [savedLevels, setSavedLevels] = useState(prefs);
  const [savedActive, setSavedActive] = useState<Record<number, boolean>>(() => Object.fromEntries(hosts.map(h => [h.id, h.active])));
  const [levels, setLevels] = useState(prefs);
  const [active, setActive] = useState(savedActive);
  const roomSets = () => Object.fromEntries(hosts.map(h => [h.id, [...h.rooms].sort().join('|')]));
  const [savedRooms, setSavedRooms] = useState<Record<number, string>>(roomSets);
  const [hostRooms, setHostRooms] = useState<Record<number, string>>(roomSets);
  const [view, setView] = useState<View>(initialView);
  const capsOf = () => Object.fromEntries(hosts.map(h => [h.id, { max: h.maxStreams == null ? '' : String(h.maxStreams), pct: h.maxBrandPct }])) as Record<number, { max: string; pct: string }>;
  const [savedCaps, setSavedCaps] = useState(capsOf);
  const [caps, setCaps] = useState(capsOf);
  const [monthId, setMonthId] = useState(months[0]?.id ?? 0);
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);

  const changedLevels = Object.keys(levels).filter(k => (levels[k] || 'excluded') !== (savedLevels[k] || 'excluded'));
  const changedActive = Object.keys(active).map(Number).filter(id => active[id] !== savedActive[id]);
  const changedRooms = Object.keys(hostRooms).map(Number).filter(id => hostRooms[id] !== savedRooms[id]);
  const normPct = (v: string) => { const t = v.trim(); if (!t) return ''; const n = parseFloat(t); return Number.isFinite(n) ? String(Math.round((t.includes('%') || n > 1 ? n : n * 100) * 10) / 10) : t; };
  const changedCaps = Object.keys(caps).map(Number).filter(id => caps[id].max.trim() !== savedCaps[id].max || normPct(caps[id].pct) !== normPct(savedCaps[id].pct));
  const setCap = (id: number, field: 'max' | 'pct', v: string) => { setMsg(null); setCaps(c => ({ ...c, [id]: { ...c[id], [field]: v } })); };
  const dirty = changedLevels.length + changedActive.length + changedRooms.length + changedCaps.length;
  const has = (hostId: number, room: string) => (hostRooms[hostId] || '').split('|').includes(room);
  const toggleRoom = (hostId: number, room: string) => {
    setMsg(null);
    setHostRooms(r => {
      const cur = (r[hostId] || '').split('|').filter(Boolean);
      const next = cur.includes(room) ? cur.filter(x => x !== room) : [...cur, room];
      return { ...r, [hostId]: next.sort().join('|') };
    });
  };
  const switchView = (v: View) => {
    setView(v);
    const u = new URL(window.location.href);
    if (v !== 'brands') u.searchParams.set('view', v); else u.searchParams.delete('view');
    window.history.replaceState(null, '', u);
  };

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setLevel = (hostId: number, brandId: number, level: Level) => { setMsg(null); setLevels(l => ({ ...l, [hostId + '|' + brandId]: level })); };
  const setHostActive = (hostId: number, value: boolean) => { setMsg(null); setActive(a => ({ ...a, [hostId]: value })); };
  const discard = () => { setLevels(savedLevels); setActive(savedActive); setHostRooms(savedRooms); setCaps(savedCaps); setMsg(null); };

  async function save() {
    const empty = changedRooms.filter(id => !hostRooms[id]);
    if (empty.length) {
      setMsg({ kind: 'bad', text: `Give each host at least one room: ${empty.map(id => hosts.find(h => h.id === id)?.name).join(', ')}.` });
      return;
    }
    setBusy(true); setMsg(null);
    const jobs: { hostId: number; body: object; done: () => void }[] = [
      ...changedActive.map(id => ({ hostId: id, body: { active: active[id] }, done: () => setSavedActive(a => ({ ...a, [id]: active[id] })) })),
      ...changedCaps.map(id => ({ hostId: id, body: { maxStreams: caps[id].max.trim(), maxBrandPct: caps[id].pct.trim() }, done: () => setSavedCaps(c => ({ ...c, [id]: { max: caps[id].max.trim(), pct: normPct(caps[id].pct) + '%' } })) })),
      ...changedRooms.map(id => ({ hostId: id, body: { rooms: hostRooms[id].split('|') }, done: () => setSavedRooms(r => ({ ...r, [id]: hostRooms[id] })) })),
      ...changedLevels.map(k => {
        const [hostId, brandId] = k.split('|').map(Number);
        return { hostId, body: { brandId, level: levels[k] }, done: () => setSavedLevels(l => ({ ...l, [k]: levels[k] })) };
      }),
    ];
    let ok = 0; const errors: string[] = [];
    for (const j of jobs) {
      try {
        const res = await fetch(`/api/hosts/${j.hostId}`, { method: 'PATCH', headers: { 'content-type': 'application/json' }, body: JSON.stringify(j.body) });
        const out = await res.json().catch(() => ({}));
        if (!res.ok) throw new Error(out.error || 'Could not save');
        j.done(); ok++;
      } catch (e) { errors.push((hosts.find(h => h.id === j.hostId)?.name || 'Host') + ': ' + (e as Error).message); }
    }
    setBusy(false);
    setMsg(errors.length
      ? { kind: 'bad', text: `Saved ${ok} of ${jobs.length} changes. Not saved: ${errors.slice(0, 3).join('; ')}${errors.length > 3 ? '…' : ''}` }
      : { kind: 'ok', text: `Saved ${ok} change${ok === 1 ? '' : 's'}.` });
  }

  const bar = (
    <div className={'matrix-save' + (dirty ? ' dirty' : '')} role="region" aria-label="Save host changes">
      <span className="small">
        {dirty ? <strong>{dirty} unsaved change{dirty === 1 ? '' : 's'}</strong> : msg ? null : <span className="muted">No unsaved changes</span>}
        {msg && <span className={msg.kind === 'ok' ? 'ok-text' : 'bad-text'}> {msg.text}</span>}
      </span>
      {dirty > 0 && <button type="button" className="link" onClick={discard} disabled={busy}>Discard</button>}
      <button type="button" className="primary" onClick={save} disabled={!dirty || busy}>{busy ? 'Saving…' : 'Save'}</button>
    </div>
  );

  const params = view === 'brands' ? {} : { view };
  const capTotal = activeHosts0(hosts, active).reduce((a, h) => a + (parseInt(caps[h.id]?.max, 10) || 0), 0);
  const month = months.find(x => x.id === monthId);
  const activeHosts = activeHosts0(hosts, active);

  return (
    <>
      <div className="matrix-head">
        <div className="tabs" role="tablist" aria-label="Host fit view">
          {VIEWS.map(v => (
            <button key={v.id} type="button" role="tab" aria-selected={view === v.id} className={'view-' + v.id + (view === v.id ? ' on' : '')} onClick={() => switchView(v.id)}>
              <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><path d={v.icon} /></svg>
              {v.label}
            </button>
          ))}
        </div>
        {bar}
      </div>
      <div className="table-wrap sticky-matrix" data-tour="hosts-table">
        <table className="matrix hosts-matrix">
          <thead>
            <tr>
              <SortHeader label="Host" k="host" sort={sort} dir={dir} params={params} className="sticky-col" />
              <SortHeader label="Status" k="status" sort={sort} dir={dir} params={params} />
              <SortHeader label="Login" k="login" sort={sort} dir={dir} params={params} />
              <SortHeader label="Max / month" k="max" sort={sort} dir={dir} params={params} className="num" />
              <SortHeader label="Max % per brand" k="pct" sort={sort} dir={dir} params={params} className="num" />
              <th>Platforms</th>
              {view === 'brands'
                ? brands.map(b => <th key={b.id} className="brand-col"><span>{b.name}</span></th>)
                : view === 'rooms' && rooms.map(r => (
                  <th key={r.name} className="brand-col room-col" title={r.status !== 'available' ? `${r.name}: ${r.status}` : undefined}>
                    <span>{r.name}{r.status !== 'available' ? ' *' : ''}</span>
                  </th>
                ))}
            </tr>
          </thead>
          <tbody>
            {hosts.map((h, idx) => {
              const on = active[h.id];
              const st = on !== savedActive[h.id] ? 'dirty' : '';
              return (
                <tr key={h.id} className={on ? undefined : 'row-inactive'}>
                  <td className="h sticky-col">
                    <Link href={`/admin/hosts/${h.id}`} data-tour={idx === 0 ? 'hosts-first' : undefined}><strong>{h.name}</strong></Link>
                    {h.needsSetup && on && <span className="badge bad" data-tip={'Needs setup:\nMissing a monthly cap, max % per brand or platforms. Click the name to fix; the scheduler won’t run until it’s done or the host is set to Inactive.'}> needs setup</span>}
                  </td>
                  <td className="h">
                    <select value={on ? 'active' : 'inactive'} aria-label={`${h.name} status`}
                      className={'active-select ' + (on ? 'on' : 'off') + (st ? ' ' + st : '')}
                      data-tip={'Status:\nActive hosts are scheduled. Inactive hosts are skipped by the scheduler and hidden from new pre-planned bookings; their settings and availability are kept.'}
                      onChange={e => setHostActive(h.id, e.target.value === 'active')}>
                      <option value="active">Active</option>
                      <option value="inactive">Inactive</option>
                    </select>
                  </td>
                  <td className="h small">{h.login ?? <span className="muted">none</span>}</td>
                  {view === 'caps' ? <>
                    <td className={'num cap-cell' + (caps[h.id].max.trim() !== savedCaps[h.id].max ? ' dirty' : '')}>
                      <input type="number" min={0} step={1} value={caps[h.id].max} aria-label={`${h.name} max streams per month`} onChange={e => setCap(h.id, 'max', e.target.value)} />
                    </td>
                    <td className={'num cap-cell' + (normPct(caps[h.id].pct) !== normPct(savedCaps[h.id].pct) ? ' dirty' : '')}>
                      <input type="text" inputMode="decimal" value={caps[h.id].pct} placeholder="40%" aria-label={`${h.name} max % per brand`} onChange={e => setCap(h.id, 'pct', e.target.value)} />
                    </td>
                  </> : <>
                    <td className="num">{caps[h.id].max || '–'}</td>
                    <td className="num">{caps[h.id].pct || '–'}</td>
                  </>}
                  <td className="h small">{h.platforms}</td>
                  {view === 'rooms' && rooms.map(r => {
                    const on2 = has(h.id, r.name);
                    const was = (savedRooms[h.id] || '').split('|').includes(r.name);
                    return (
                      <td key={r.name} className={'pref-cell room-cell ' + (on2 ? 'preferred' : 'excluded') + (on2 !== was ? ' dirty' : '')}>
                        <button type="button" aria-pressed={on2} aria-label={`${h.name} in ${r.name}`}
                          title={`${h.name} · ${r.name}: ${on2 ? 'Can use this room' : 'Never put in this room'}. Click to change.`}
                          onClick={() => toggleRoom(h.id, r.name)}>{on2 ? '✓' : '–'}</button>
                      </td>
                    );
                  })}
                  {view === 'brands' && brands.map(b => {
                    const key = h.id + '|' + b.id;
                    const lv: Level = levels[key] || 'excluded';
                    const s = lv !== (savedLevels[key] || 'excluded') ? 'dirty' : '';
                    return (
                      <td key={b.id} className={'pref-cell ' + lv + (s ? ' ' + s : '')}>
                        <select value={lv} aria-label={`${h.name} for ${b.name}`} title={`${h.name} · ${b.name}: ${LEVEL_NAME[lv]}`}
                          onChange={e => setLevel(h.id, b.id, e.target.value as Level)}>
                          {(['preferred', 'regular', 'excluded'] as Level[]).map(l => <option key={l} value={l}>{LEVEL_LABEL[l]} {l === lv ? '' : '· ' + LEVEL_NAME[l]}</option>)}
                        </select>
                      </td>
                    );
                  })}
                </tr>
              );
            })}
          </tbody>
          {view === 'caps' && (
            <tfoot>
              <tr>
                <td className="h sticky-col small"><strong>Active hosts&rsquo; total</strong></td>
                <td colSpan={2} className="h small">
                  {months.length > 0 && <>
                    Compare with{' '}
                    <select value={monthId} onChange={e => setMonthId(Number(e.target.value))} aria-label="Month to compare">
                      {months.map(x => <option key={x.id} value={x.id}>{x.label}</option>)}
                    </select>
                  </>}
                </td>
                <td className="num"><strong>{capTotal}</strong></td>
                <td colSpan={2} className="h small">
                  {month && <span className={capTotal >= month.total ? 'ok-text' : 'bad-text'}>
                    {month.label} commitments: <strong>{month.total}</strong> sessions &middot; {capTotal >= month.total ? `${capTotal - month.total} spare` : `${month.total - capTotal} short`}
                  </span>}
                </td>
              </tr>
            </tfoot>
          )}
          {view === 'rooms' && (
            <tfoot>
              <tr>
                <td className="h sticky-col small"><strong>Active hosts who can use it</strong></td>
                <td colSpan={5} />
                {rooms.map(r => <td key={r.name} className="num"><strong>{activeHosts.filter(h => has(h.id, r.name)).length}</strong></td>)}
              </tr>
            </tfoot>
          )}
        </table>
      </div>
      {view === 'rooms' && rooms.some(r => r.status !== 'available') && (
        <p className="small muted">
          * Room status from Brands, rooms &amp; team:{' '}
          {rooms.filter(r => r.status !== 'available').map(r => `${r.name} is ${r.status === 'last resort' ? 'last resort (used only when the other rooms are full)' : r.status === 'unavailable' ? 'unavailable (never used, whatever is ticked here)' : r.status}`).join('; ')}.
        </p>
      )}
      {bar}
    </>
  );
}

function activeHosts0(hosts: MatrixHost[], active: Record<number, boolean>) { return hosts.filter(h => active[h.id]); }

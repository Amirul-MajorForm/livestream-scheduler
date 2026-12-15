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
}

const LEVEL_LABEL: Record<Level, string> = { preferred: 'P', regular: 'R', excluded: '–' };
const LEVEL_NAME: Record<Level, string> = { preferred: 'Preferred', regular: 'Regular', excluded: 'Excluded (never scheduled)' };

/**
 * Hosts grid with in-place editing: each brand cell and the Status column are dropdowns. Changes
 * are highlighted and saved together with Save (or thrown away with Discard). Headers (and the host column) stay visible while scrolling.
 */
export default function HostMatrix({ hosts, brands, prefs, sort, dir }: {
  hosts: MatrixHost[];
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
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<{ kind: 'ok' | 'bad'; text: string } | null>(null);

  const changedLevels = Object.keys(levels).filter(k => (levels[k] || 'excluded') !== (savedLevels[k] || 'excluded'));
  const changedActive = Object.keys(active).map(Number).filter(id => active[id] !== savedActive[id]);
  const dirty = changedLevels.length + changedActive.length;

  // Warn before leaving the page with unsaved changes.
  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => { e.preventDefault(); e.returnValue = ''; };
    window.addEventListener('beforeunload', warn);
    return () => window.removeEventListener('beforeunload', warn);
  }, [dirty]);

  const setLevel = (hostId: number, brandId: number, level: Level) => { setMsg(null); setLevels(l => ({ ...l, [hostId + '|' + brandId]: level })); };
  const setHostActive = (hostId: number, value: boolean) => { setMsg(null); setActive(a => ({ ...a, [hostId]: value })); };
  const discard = () => { setLevels(savedLevels); setActive(savedActive); setMsg(null); };

  async function save() {
    setBusy(true); setMsg(null);
    const jobs: { hostId: number; body: object; done: () => void }[] = [
      ...changedActive.map(id => ({ hostId: id, body: { active: active[id] }, done: () => setSavedActive(a => ({ ...a, [id]: active[id] })) })),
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

  return (
    <>
      {bar}
      <div className="table-wrap sticky-matrix" data-tour="hosts-table">
        <table className="matrix hosts-matrix">
          <thead>
            <tr>
              <SortHeader label="Host" k="host" sort={sort} dir={dir} params={{}} className="sticky-col" />
              <SortHeader label="Status" k="status" sort={sort} dir={dir} params={{}} />
              <SortHeader label="Login" k="login" sort={sort} dir={dir} params={{}} />
              <SortHeader label="Max / month" k="max" sort={sort} dir={dir} params={{}} className="num" />
              <SortHeader label="Max % per brand" k="pct" sort={sort} dir={dir} params={{}} className="num" />
              <th>Platforms</th>
              {brands.map(b => <th key={b.id} className="brand-col"><span>{b.name}</span></th>)}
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
                  <td className="num">{h.maxStreams ?? '–'}</td>
                  <td className="num">{h.maxBrandPct || '–'}</td>
                  <td className="h small">{h.platforms}</td>
                  {brands.map(b => {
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
        </table>
      </div>
      {bar}
    </>
  );
}

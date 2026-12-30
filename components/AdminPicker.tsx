'use client';

import { useEffect, useRef, useState } from 'react';
import { useRouter } from 'next/navigation';
import { BRAND_PALETTE } from '@/lib/colors';

type Save = (runId: number, id: number, names: string[]) => Promise<{ ok: boolean; error?: string; admins?: string[] }>;

const fallbackColor = (name: string) => {
  let h = 0;
  for (const c of name.toLowerCase()) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  return BRAND_PALETTE[h % BRAND_PALETTE.length].edge;
};

/**
 * The Admin cell: coloured pills for the people looking after a stream. Click to tick or untick
 * people (or add a new name). Saves straight away without reloading the page.
 */
export default function AdminPicker({ runId, id, value, team, colors, save, label, notNeeded }: {
  runId: number; id: number; value: string[]; team: string[]; colors: Record<string, string>; save: Save; label: string;
  /** The stream's room doesn't need an admin (e.g. Tanah Merah). */
  notNeeded?: boolean;
}) {
  const router = useRouter();
  const [names, setNames] = useState(value);
  const [open, setOpen] = useState(false);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const [draft, setDraft] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const colorOf = (n: string) => colors[n.toLowerCase()] || fallbackColor(n);
  const options = [...new Set([...team, ...names])].sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const needle = draft.trim().toLowerCase();
  const shown = options.filter(n => !needle || n.toLowerCase().includes(needle));
  const canAdd = !!needle && !options.some(n => n.toLowerCase() === needle);
  const search = useRef<HTMLInputElement>(null);

  useEffect(() => { setNames(value); }, [value.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    setDraft(''); setTimeout(() => search.current?.focus(), 0);
    const close = (e: Event) => {
      if (e instanceof KeyboardEvent ? e.key === 'Escape' : !pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false);
    };
    const away = () => setOpen(false);
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', close);
    window.addEventListener('resize', away);
    document.querySelector('.run-scroll')?.addEventListener('scroll', away);
    return () => {
      document.removeEventListener('mousedown', close); document.removeEventListener('keydown', close);
      window.removeEventListener('resize', away); document.querySelector('.run-scroll')?.removeEventListener('scroll', away);
    };
  }, [open]);

  const commit = async (next: string[]) => {
    const before = names;
    setNames(next); setBusy(true); setError('');
    const res = await save(runId, id, next).catch(() => ({ ok: false, error: 'Could not save. Check your connection and try again.' }));
    setBusy(false);
    if (!res.ok) { setNames(before); setError(res.error || 'Could not save'); return; }
    if ('admins' in res && res.admins) setNames(res.admins);
    router.refresh(); window.dispatchEvent(new Event('activity-changed')); // updates the history tooltip and filters; keeps your scroll position
  };
  const toggle = (n: string) => commit(names.includes(n) ? names.filter(x => x !== n) : [...names, n]);

  return (
    <>
      <button ref={btn} type="button" className={'admin-picker' + (names.length ? '' : ' empty') + (busy ? ' busy' : '')} aria-label={label} aria-expanded={open}
        onClick={() => {
          const r = btn.current!.getBoundingClientRect();
          setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 320), left: Math.min(r.left, window.innerWidth - 250) });
          setOpen(o => !o);
        }}>
        {names.length
          ? names.map(n => <span key={n} className="person-pill" style={{ '--bc': colorOf(n) } as React.CSSProperties}>{n}</span>)
          : notNeeded ? <span className="admin-not-needed" title="This room doesn't need an admin (Planning rules)">Not needed</span> : <span>No admin</span>}
        <span className="caret" aria-hidden="true">&#9662;</span>
      </button>
      {error && <span className="badge bad small" style={{ marginLeft: 4 }}>{error}</span>}
      {open && (
        <div ref={pop} className="admin-pop" style={{ top: pos.top, left: pos.left }} role="dialog" aria-label={label}>
          <input ref={search} autoFocus className="pick-search" value={draft} onChange={e => setDraft(e.target.value)} placeholder="Search or add a name…" aria-label="Search or add a name"
            onKeyDown={e => {
              if (e.key !== 'Enter') return;
              e.preventDefault();
              if (shown.length === 1 && !canAdd) toggle(shown[0]);
              else if (canAdd) { commit([...names, draft.trim().replace(/\s+/g, ' ').slice(0, 40)]); setDraft(''); }
            }} />
          <div className="small muted" style={{ margin: '6px 0 4px' }}>Tick everyone looking after this stream</div>
          <ul>
            {shown.map(n => (
              <li key={n}>
                <label>
                  <input type="checkbox" checked={names.includes(n)} onChange={() => toggle(n)} disabled={busy} />
                  <span className="person-pill" style={{ '--bc': colorOf(n) } as React.CSSProperties}>{n}</span>
                </label>
              </li>
            ))}
            {canAdd && (
              <li><button type="button" className="pick-opt" disabled={busy}
                onClick={() => { commit([...names, draft.trim().replace(/\s+/g, ' ').slice(0, 40)]); setDraft(''); }}>+ Add &ldquo;{draft.trim()}&rdquo;</button></li>
            )}
            {!shown.length && !canAdd && <li className="small muted">No names yet: type one above to add it.</li>}
          </ul>
          <div className="row-actions" style={{ marginTop: 8, justifyContent: 'space-between' }}>
            {names.length > 0 ? <button type="button" className="link" onClick={() => commit([])} disabled={busy}>Clear</button> : <span />}
            <button type="button" className="primary" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </>
  );
}

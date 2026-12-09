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
export default function AdminPicker({ runId, id, value, team, colors, save, label }: {
  runId: number; id: number; value: string[]; team: string[]; colors: Record<string, string>; save: Save; label: string;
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
  const options = [...new Set([...team, ...names])].sort((a, b) => a.localeCompare(b));

  useEffect(() => { setNames(value); }, [value.join('|')]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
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
          : <span>No admin</span>}
        <span className="caret" aria-hidden="true">&#9662;</span>
      </button>
      {error && <span className="badge bad small" style={{ marginLeft: 4 }}>{error}</span>}
      {open && (
        <div ref={pop} className="admin-pop" style={{ top: pos.top, left: pos.left }} role="dialog" aria-label={label}>
          <div className="small muted" style={{ marginBottom: 6 }}>Tick everyone looking after this stream</div>
          <ul>
            {options.map(n => (
              <li key={n}>
                <label>
                  <input type="checkbox" checked={names.includes(n)} onChange={() => toggle(n)} disabled={busy} />
                  <span className="person-pill" style={{ '--bc': colorOf(n) } as React.CSSProperties}>{n}</span>
                </label>
              </li>
            ))}
            {!options.length && <li className="small muted">No names yet: add one below.</li>}
          </ul>
          <form className="admin-add" onSubmit={e => {
            e.preventDefault(); e.stopPropagation();
            const n = draft.trim().replace(/\s+/g, ' ').slice(0, 40);
            if (n && !names.some(x => x.toLowerCase() === n.toLowerCase())) commit([...names, n]);
            setDraft('');
          }}>
            <input value={draft} onChange={e => setDraft(e.target.value)} placeholder="Someone else…" aria-label="Add a name" />
            <button type="submit" disabled={!draft.trim() || busy}>Add</button>
          </form>
          <div className="row-actions" style={{ marginTop: 8, justifyContent: 'space-between' }}>
            {names.length > 0 ? <button type="button" className="link" onClick={() => commit([])} disabled={busy}>Clear</button> : <span />}
            <button type="button" className="primary" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>
      )}
    </>
  );
}

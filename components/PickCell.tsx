'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useRouter } from 'next/navigation';

export type PickField = 'host' | 'brand' | 'period' | 'platform' | 'room' | 'phone' | 'computer';
type Save = (runId: number, id: number, field: PickField, value: string) => Promise<{ ok: boolean; error?: string }>;
export type PickOption = { value: string; label: string; color?: string };

/**
 * A schedule cell (host, brand, period, platform or room) that opens a small searchable list,
 * like the Admin picker: options sorted A–Z, type to filter, click (or Enter) to choose.
 * Saves straight away without reloading the page.
 */
export default function PickCell({ runId, id, field, value, options, emptyLabel, kind, save, label, extra, multi }: {
  runId: number; id: number; field: PickField; value: string; options: PickOption[];
  /** Shown (and offered first) for "none", e.g. "No host". Omit when a value is required. */
  emptyLabel?: string;
  /** How the current value looks: a tinted pill (brand, room), a badge (period) or plain text. */
  kind: 'pill' | 'badge' | 'text';
  save: Save; label: string; extra?: string;
  /** Tick several (e.g. two phones for TikTok & Shopee): saved as "A, B" when the list closes. */
  multi?: boolean;
}) {
  const router = useRouter();
  const [cur, setCur] = useState(value);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [hi, setHi] = useState(0);
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const search = useRef<HTMLInputElement>(null);
  const split = (v: string) => v.split(',').map(x => x.trim()).filter(Boolean);
  // Multi: the ticks while the list is open, saved when it closes.
  const [draft, setDraft] = useState<string[]>([]);
  const draftRef = useRef<string[] | null>(null);
  const isOn = (v: string) => multi ? (v ? draft.some(x => x.toLowerCase() === v.toLowerCase()) : !draft.length) : v.toLowerCase() === cur.toLowerCase();

  useEffect(() => { setCur(value); }, [value]);

  const sorted = [...options].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const needle = q.trim().toLowerCase();
  const list: PickOption[] = [
    ...(emptyLabel && (!needle || emptyLabel.toLowerCase().includes(needle)) ? [{ value: '', label: emptyLabel }] : []),
    ...sorted.filter(o => !needle || o.label.toLowerCase().includes(needle)),
  ];
  const current = multi ? undefined : options.find(o => o.value.toLowerCase() === cur.toLowerCase());

  useEffect(() => {
    if (!open) return;
    setTimeout(() => search.current?.focus(), 0);
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) shut(); };
    const away = () => shut();
    document.addEventListener('mousedown', close);
    window.addEventListener('resize', away);
    document.querySelector('.run-scroll')?.addEventListener('scroll', away);
    return () => {
      document.removeEventListener('mousedown', close);
      window.removeEventListener('resize', away); document.querySelector('.run-scroll')?.removeEventListener('scroll', away);
    };
  }, [open]);

  // Closing the list: in multi mode, save the ticks if they changed.
  function shut() {
    setOpen(false);
    const d = draftRef.current;
    draftRef.current = null;
    if (multi && d) { const next = d.join(', '); if (next !== split(cur).join(', ')) choose(next); }
  }
  const toggle = (v: string) => {
    const next = !v ? [] : draft.some(x => x.toLowerCase() === v.toLowerCase()) ? draft.filter(x => x.toLowerCase() !== v.toLowerCase()) : [...draft, v];
    // Keep them in the list's order (e.g. Phone 3, Phone 6).
    const ordered = sorted.map(o => o.value).filter(x => next.some(n => n.toLowerCase() === x.toLowerCase()));
    setDraft(ordered); draftRef.current = ordered;
  };
  const pickOpt = (v: string) => multi ? toggle(v) : choose(v);

  const choose = async (next: string) => {
    setOpen(false);
    if (next === cur) return;
    const before = cur;
    setCur(next); setBusy(true); setError('');
    const res = await save(runId, id, field, next).catch(() => ({ ok: false, error: 'Could not save. Check your connection and try again.' }));
    setBusy(false);
    if (!res.ok) { setCur(before); setError(res.error || 'Could not save'); return; }
    router.refresh(); window.dispatchEvent(new Event('activity-changed')); // keeps your scroll position
  };

  const shown = current?.label ?? cur;
  const face = !cur
    ? <span className={'pick-empty' + (field === 'phone' || field === 'computer' ? ' soft' : '')}>{emptyLabel || 'Choose'}</span>
    : kind === 'pill'
      ? <span className="brand-pill" style={current?.color ? ({ '--bc': current.color } as React.CSSProperties) : undefined}>{shown}</span>
      : kind === 'badge'
        ? <span className={'badge ' + (cur === 'MEGA' ? 'mega' : '')}>{shown}</span>
        : <span className="pick-text">{shown}</span>;

  return (
    <>
      <button ref={btn} type="button" className={'pick-cell' + (cur ? '' : ' empty') + (busy ? ' busy' : '')} aria-label={label} aria-expanded={open}
        title={cur ? String(shown) + (extra ? ' ' + extra : '') : undefined}
        aria-haspopup="listbox"
        onClick={() => {
          const r = btn.current!.getBoundingClientRect();
          setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 330), left: Math.min(r.left, window.innerWidth - 250) });
          setQ(''); setHi(0);
          if (open) { shut(); return; }
          if (multi) { const d = split(cur); setDraft(d); draftRef.current = d; }
          setOpen(true);
        }}>
        {face}{extra && <span className="small muted"> {extra}</span>}
        <span className="caret" aria-hidden="true">&#9662;</span>
      </button>
      {error && <span className="badge bad small" style={{ marginLeft: 4 }}>{error}</span>}
      {open && createPortal(
        <div ref={pop} className="admin-pop pick-pop" style={{ top: pos.top, left: pos.left }} role="dialog" aria-label={label}>
          <input ref={search} autoFocus className="pick-search" value={q} placeholder="Search…" aria-label="Search"
            onChange={e => { setQ(e.target.value); setHi(0); }}
            onKeyDown={e => {
              if (e.key === 'ArrowDown') { e.preventDefault(); setHi(h => Math.min(h + 1, list.length - 1)); }
              else if (e.key === 'ArrowUp') { e.preventDefault(); setHi(h => Math.max(h - 1, 0)); }
              else if (e.key === 'Enter') { e.preventDefault(); if (list[hi]) pickOpt(list[hi].value); }
              else if (e.key === 'Escape') shut();
            }} />
          <ul role="listbox">
            {list.map((o, i) => (
              <li key={o.value || '__none'} role="option" aria-selected={isOn(o.value)}>
                <button type="button" className={'pick-opt' + (i === hi ? ' hi' : '') + (isOn(o.value) ? ' on' : '')}
                  onMouseEnter={() => setHi(i)} onClick={() => pickOpt(o.value)}>
                  {multi && o.value && <input type="checkbox" readOnly checked={isOn(o.value)} tabIndex={-1} aria-hidden="true" style={{ margin: 0 }} />}
                  {o.color && <span className="pick-dot" style={{ background: o.color }} />}
                  <span className={o.value ? '' : 'muted'}>{o.label}</span>
                  {!multi && isOn(o.value) && <span className="pick-check" aria-hidden="true">&#10003;</span>}
                </button>
              </li>
            ))}
            {!list.length && <li className="small muted" style={{ padding: '4px 2px' }}>No match</li>}
          </ul>
          {multi && <div className="pick-done"><span className="small muted">Tick one or more</span><button type="button" className="primary" onClick={shut}>Done</button></div>}
        </div>, document.body
      )}
    </>
  );
}

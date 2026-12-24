'use client';

import { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';

import { MULTI_SEP } from '@/lib/multi';

/**
 * A filter that looks like a dropdown but lets you tick several options (e.g. hosts or brands),
 * with a search box. Either controlled (value + onChange), or inside a FilterForm with `name`:
 * then it writes a hidden input and re-submits the form when the ticks change.
 */
export default function MultiFilter({ options, value, onChange, name, allLabel, noun, label, keepOrder }: {
  options: { value: string; label: string }[];
  value: string[];
  onChange?: (next: string[]) => void;
  name?: string;
  /** "All hosts" */
  allLabel: string;
  /** Plural used for "3 hosts" */
  noun: string;
  label: string;
  /** Keep the options in the order given (e.g. Mon to Sun) instead of A to Z. */
  keepOrder?: boolean;
}) {
  const [sel, setSel] = useState<string[]>(value);
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [pos, setPos] = useState({ top: 0, left: 0 });
  const btn = useRef<HTMLButtonElement>(null);
  const pop = useRef<HTMLDivElement>(null);
  const hidden = useRef<HTMLInputElement>(null);

  useEffect(() => { setSel(value); }, [value.join(MULTI_SEP)]); // eslint-disable-line react-hooks/exhaustive-deps

  useEffect(() => {
    if (!open) return;
    const close = (e: Event) => { if (!pop.current?.contains(e.target as Node) && !btn.current?.contains(e.target as Node)) setOpen(false); };
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') setOpen(false); };
    document.addEventListener('mousedown', close);
    document.addEventListener('keydown', esc);
    window.addEventListener('resize', () => setOpen(false), { once: true });
    return () => { document.removeEventListener('mousedown', close); document.removeEventListener('keydown', esc); };
  }, [open]);

  const sorted = keepOrder ? options : [...options].sort((a, b) => a.label.localeCompare(b.label, undefined, { sensitivity: 'base' }));
  const needle = q.trim().toLowerCase();
  const shown = sorted.filter(o => !needle || o.label.toLowerCase().includes(needle));

  // Controlled: applies at once. In a form (name): applies when the list closes, so it stays open while ticking.
  const apply = (next: string[]) => { setSel(next); onChange?.(next); };
  const wasOpen = useRef(false);
  useEffect(() => {
    if (open) { wasOpen.current = true; return; }
    if (!wasOpen.current || !name || !hidden.current) return;
    wasOpen.current = false;
    const v = sel.join(MULTI_SEP);
    if (v === value.join(MULTI_SEP)) return;
    hidden.current.value = v;
    hidden.current.form?.requestSubmit();
  }, [open]); // eslint-disable-line react-hooks/exhaustive-deps
  const toggle = (v: string) => apply(sel.includes(v) ? sel.filter(x => x !== v) : [...sel, v]);

  const labelOf = (v: string) => options.find(o => o.value === v)?.label ?? v;
  const face = !sel.length ? allLabel : sel.length === 1 ? labelOf(sel[0]) : `${sel.length} ${noun}`;

  return (
    <>
      {name && <input ref={hidden} type="hidden" name={name} defaultValue={sel.join(MULTI_SEP)} />}
      <button ref={btn} type="button" className={'multi-filter' + (sel.length ? ' on' : '')} aria-label={label} aria-expanded={open} aria-haspopup="dialog"
        title={sel.length > 1 ? sel.map(labelOf).join(', ') : undefined}
        onClick={() => {
          const r = btn.current!.getBoundingClientRect();
          setPos({ top: Math.min(r.bottom + 4, window.innerHeight - 360), left: Math.min(r.left, window.innerWidth - 270) });
          setQ(''); setOpen(o => !o);
        }}>
        <span className="mf-face">{face}</span>
        <span className="caret" aria-hidden="true">&#9662;</span>
      </button>
      {open && createPortal(
        <div ref={pop} className="admin-pop pick-pop mf-pop" style={{ top: pos.top, left: pos.left }} role="dialog" aria-label={label}
          // React passes events up through portals: keep ticks and typing from re-submitting the filter form early.
          onChange={e => e.stopPropagation()} onInput={e => e.stopPropagation()}>
          <input autoFocus className="pick-search" value={q} onChange={e => setQ(e.target.value)} placeholder="Search…" aria-label="Search"
            onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (shown.length === 1) toggle(shown[0].value); } }} />
          <div className="mf-actions small">
            <button type="button" className="link" onClick={() => apply([...new Set([...sel, ...shown.map(o => o.value)])])}>
              {needle ? 'Tick these' : 'Tick all'}
            </button>
            <button type="button" className="link" onClick={() => apply([])} disabled={!sel.length}>Clear</button>
          </div>
          <ul>
            {shown.map(o => (
              <li key={o.value}>
                <label>
                  <input type="checkbox" checked={sel.includes(o.value)} onChange={() => toggle(o.value)} />
                  <span>{o.label}</span>
                </label>
              </li>
            ))}
            {!shown.length && <li className="small muted">No match</li>}
          </ul>
          <div className="row-actions" style={{ marginTop: 8, justifyContent: 'flex-end' }}>
            <button type="button" className="primary" onClick={() => setOpen(false)}>Done</button>
          </div>
        </div>, document.body
      )}
    </>
  );
}

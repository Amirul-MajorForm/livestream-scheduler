'use client';

import { useState } from 'react';

export type ClashItem = { kind: 'room' | 'phone' | 'computer' | 'host'; name: string; when: string; a: { id: number; label: string }; b: { id: number; label: string } };
const LABEL = { room: 'Rooms', phone: 'Phones', computer: 'Laptops', host: 'Hosts' } as const;

/** "Check clashes": lists every room, phone, laptop or host booked on two streams at overlapping times. */
export default function ClashCheck({ clashes }: { clashes: ClashItem[] }) {
  const [open, setOpen] = useState(false);
  const go = (id: number) => {
    setOpen(false);
    const row = document.getElementById('s' + id);
    // Hidden by a filter or on another tab: open the full list at that row.
    if (!row) { location.href = location.pathname + '#s' + id; return; }
    row.scrollIntoView({ block: 'center', behavior: 'smooth' });
    row.classList.add('row-flash'); setTimeout(() => row.classList.remove('row-flash'), 2000);
  };
  const kinds = (Object.keys(LABEL) as ClashItem['kind'][]);
  return (
    <>
      <button type="button" className={clashes.length ? 'clash-btn bad' : 'clash-btn'} onClick={() => setOpen(true)}
        title="Check that no room, phone, laptop or host is on two streams at the same time">
        {clashes.length ? `⚠ ${clashes.length} clash${clashes.length === 1 ? '' : 'es'}` : '✓ Check clashes'}
      </button>
      {open && (
        <div className="comment-modal assign-modal" role="dialog" aria-modal="true" aria-label="Clashes" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="comment-modal-box card assign-box">
            <div className="inline" style={{ justifyContent: 'space-between', width: '100%' }}>
              <h2 style={{ margin: 0 }}>Clashes</h2>
              <button type="button" className="link" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>
            <p className="small muted">Rooms, phones, laptops and hosts on two streams at overlapping times, across this whole version (confirmed and tentative; cancelled streams left out). Back-to-back streams are fine. Admins aren&rsquo;t checked: one admin can look after several streams at once.</p>
            <div className="clash-sum">
              {kinds.map(k => { const n = clashes.filter(c => c.kind === k).length; return <span key={k} className={'badge ' + (n ? 'bad' : 'ok')}>{LABEL[k]}: {n ? n : '✓ none'}</span>; })}
            </div>
            {!clashes.length && <p style={{ marginTop: 12 }}><strong>No clashes.</strong> Nothing is double-booked.</p>}
            {kinds.filter(k => clashes.some(c => c.kind === k)).map(k => (
              <div key={k} style={{ marginTop: 12 }}>
                <h3 style={{ margin: '0 0 4px', fontSize: 14 }}>{LABEL[k]}</h3>
                <ul className="small assign-results clash-list">
                  {clashes.filter(c => c.kind === k).map((c, i) => (
                    <li key={i}><strong>{c.name}</strong> · {c.when}: <button type="button" className="link" onClick={() => go(c.a.id)}>{c.a.label}</button> and <button type="button" className="link" onClick={() => go(c.b.id)}>{c.b.label}</button></li>
                  ))}
                </ul>
              </div>
            ))}
            <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 14, width: '100%' }}>
              <button type="button" className="primary" onClick={() => setOpen(false)}>Done</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

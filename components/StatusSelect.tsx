'use client';

import { useRef, useState } from 'react';
import { CANCELLED_BY } from '@/lib/cancel';

/**
 * The stream status dropdown: submits as soon as it changes. Choosing Cancelled first asks who
 * cancelled and why (kept with the stream, and counted in Analysis > Cancellations); closing that
 * box leaves the status as it was.
 */
export default function StatusSelect({ value, label }: { value: string; label: string }) {
  const sel = useRef<HTMLSelectElement>(null);
  const [asking, setAsking] = useState(false);
  const [by, setBy] = useState('');
  const [why, setWhy] = useState('');
  const close = () => { setAsking(false); if (sel.current) sel.current.value = value; };
  return (
    <>
      <input type="hidden" name="reason" value={why.trim()} />
      <input type="hidden" name="cancelled_by" value={by} />
      <select ref={sel} name="status" defaultValue={value} className={'status-select ' + value} aria-label={label}
        onChange={e => {
          if (e.currentTarget.value === 'cancelled') { setBy(''); setWhy(''); setAsking(true); return; }
          e.currentTarget.form?.requestSubmit();
        }}>
        <option value="tentative">Tentative</option>
        <option value="confirmed">{'✓'} Confirmed</option>
        <option value="cancelled">{'✕'} Cancelled</option>
      </select>
      {asking && (
        <div className="comment-modal assign-modal" role="dialog" aria-modal="true" aria-label="Cancel stream"
          onClick={e => { if (e.target === e.currentTarget) close(); }} onKeyDown={e => { if (e.key === 'Escape') close(); }}>
          <div className="comment-modal-box card assign-box cancel-box">
            <h2 style={{ margin: '0 0 4px' }}>Cancel this stream?</h2>
            <p className="small muted" style={{ marginTop: 0 }}>It stays in the schedule, struck through, and the host&rsquo;s calendar invite is cancelled.</p>
            <div className="field"><span style={{ display: 'block', marginBottom: 6 }}>Who cancelled?</span>
              <div className="inline" style={{ flexWrap: 'wrap', gap: 6 }}>
                {CANCELLED_BY.map(c => (
                  <button key={c.value} type="button" className={'chip-btn' + (by === c.value ? ' on' : '')} aria-pressed={by === c.value} onClick={() => setBy(c.value)}>{c.label}</button>
                ))}
              </div>
            </div>
            <label className="field" style={{ marginTop: 10 }}>Reason (optional, shown in the schedule and history)
              <input autoFocus value={why} onChange={e => setWhy(e.target.value)} maxLength={500} placeholder="e.g. host unwell"
                onKeyDown={e => { if (e.key === 'Enter') { e.preventDefault(); if (by) sel.current?.form?.requestSubmit(); } }} />
            </label>
            <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 12, gap: 8 }}>
              <button type="button" onClick={close}>Keep stream</button>
              <button type="button" className="btn-bad" disabled={!by} title={by ? '' : 'Pick who cancelled'}
                onClick={() => sel.current?.form?.requestSubmit()}>Cancel stream</button>
            </div>
          </div>
        </div>
      )}
    </>
  );
}

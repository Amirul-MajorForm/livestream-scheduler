'use client';

import { useEffect, useState, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { autoAssignDevices } from '@/app/admin/actions';

type Result = Awaited<ReturnType<typeof autoAssignDevices>>;

/** "Assign phones & rooms": previews, then fills in phones, laptops and rooms for the confirmed streams. */
export default function AutoAssignButton({ runId, confirmed, tentative = 0 }: { runId: number; confirmed: number; tentative?: number }) {
  const [open, setOpen] = useState(false);
  // Tentative streams too: remembered in this browser.
  const [withTent, setWithTent] = useState(false);
  useEffect(() => { setWithTent(localStorage.getItem('assign-tentative') === '1'); }, []);
  const total = confirmed + (withTent ? tentative : 0);
  const which = withTent ? 'confirmed and tentative' : 'confirmed';
  const [mode, setMode] = useState<'fill' | 'all'>('fill');
  const [res, setRes] = useState<Result | null>(null);
  const [pending, start] = useTransition();
  const router = useRouter();
  const go = (apply: boolean) => start(async () => {
    const r = await autoAssignDevices(runId, mode, apply, withTent);
    setRes(r);
    if (apply && r.ok) router.refresh();
  });
  const pick = (m: 'fill' | 'all') => { setMode(m); setRes(null); };
  const summary = (r: Extract<Result, { ok: true }>) => {
    const { phone, computer, room } = r.count;
    const parts = [phone && `${phone} phone${phone === 1 ? '' : 's'}`, computer && `${computer} laptop${computer === 1 ? '' : 's'}`, room && `${room} room${room === 1 ? '' : 's'}`].filter(Boolean);
    if (!parts.length) return r.applied ? 'Nothing to change.' : 'Nothing would change.';
    return `${r.applied ? 'Set' : 'Will set'} ${parts.join(', ')} across ${r.confirmed} ${which} stream${r.confirmed === 1 ? '' : 's'}.`;
  };

  return (
    <>
      <button type="button" onClick={() => { setOpen(true); setRes(null); }} title="Fill in phones, laptops and rooms for the schedule's streams, following Planning rules">
        Assign phones &amp; rooms
      </button>
      {open && (
        <div className="comment-modal assign-modal" role="dialog" aria-modal="true" aria-label="Assign phones and rooms" onClick={e => { if (e.target === e.currentTarget) setOpen(false); }}>
          <div className="comment-modal-box card assign-box">
            <div className="inline" style={{ justifyContent: 'space-between', width: '100%' }}>
              <h2 style={{ margin: 0 }}>Assign phones &amp; rooms</h2>
              <button type="button" className="link" onClick={() => setOpen(false)} aria-label="Close">✕</button>
            </div>
            <p className="small muted">Reads this schedule and gives each of the {total} {which} stream{total === 1 ? '' : 's'} its phones, a laptop and a room, using the rules on <a href="/admin/rules#devices">Planning rules</a>. Rooms before December 2026 aren&rsquo;t changed.</p>
            <label className="inline small" style={{ marginBottom: 6 }}><input type="checkbox" checked={withTent}
              onChange={e => { setWithTent(e.target.checked); localStorage.setItem('assign-tentative', e.target.checked ? '1' : '0'); setRes(null); }} />
              Include tentative streams too ({tentative})</label>
            <label className="inline small"><input type="radio" checked={mode === 'fill'} onChange={() => pick('fill')} /> Only fill in what&rsquo;s empty (keep anything already set)</label>
            <label className="inline small"><input type="radio" checked={mode === 'all'} onChange={() => pick('all')} /> Redo all {which} streams (replaces what&rsquo;s there)</label>
            {res && !res.ok && <p className="flash bad">{res.error}</p>}
            {res && res.ok && (
              <div style={{ marginTop: 10 }}>
                <p style={{ margin: 0 }}><strong>{summary(res)}</strong></p>
                {res.warnings.length > 0 && (
                  <>
                    <p className="small" style={{ margin: '8px 0 0' }}>{res.warnings.length} to sort out by hand:</p>
                    <ul className="small assign-results">{res.warnings.map((w, i) => <li key={i}>{w}</li>)}</ul>
                  </>
                )}
              </div>
            )}
            <div className="inline" style={{ justifyContent: 'flex-end', marginTop: 14, width: '100%' }}>
              {res?.ok && res.applied
                ? <button type="button" className="primary" onClick={() => setOpen(false)}>Done</button>
                : <>
                    <button type="button" disabled={pending || !total} onClick={() => go(false)}>{pending ? 'Working…' : 'Preview'}</button>
                    <button type="button" className="primary" disabled={pending || !total} onClick={() => go(true)}>Assign</button>
                  </>}
            </div>
          </div>
        </div>
      )}
    </>
  );
}

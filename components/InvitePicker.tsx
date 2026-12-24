'use client';

import { useState } from 'react';
import { sendCalendarInvites } from '@/app/admin/actions';
import MultiFilter from './MultiFilter';

const ACTION = { new: 'New invite (emailed)', update: 'Update (emailed: host changed)', quiet: 'Quiet update', cancel: 'Cancellation (emailed)', sent: 'Sent, up to date' } as const;

export interface PickRow { key: string; when: string; brand: string; platform: string; action: keyof typeof ACTION; people: { name: string; email: string }[] }

/** Recipients list with a tick box per invite to send, and Send for the ticked ones. */
export default function InvitePicker({ rows, monthId, returnTo, people }: { rows: PickRow[]; monthId: number; returnTo: string; people: number }) {
  const [brands, setBrands] = useState<string[]>([]);
  const [hosts, setHosts] = useState<string[]>([]);
  const brandOpts = [...new Set(rows.map(r => r.brand))].sort((a, b) => a.localeCompare(b));
  const hostOpts = [...new Set(rows.flatMap(r => r.people.map(p => p.name)))].sort((a, b) => a.localeCompare(b));
  // Filters apply instantly; only invites that are shown and ticked are sent.
  const shown = rows.filter(r => (!brands.length || brands.includes(r.brand)) && (!hosts.length || r.people.some(p => hosts.includes(p.name))));
  const filtering = brands.length > 0 || hosts.length > 0;
  const allSendable = rows.filter(r => r.action !== 'sent');
  const sendable = shown.filter(r => r.action !== 'sent');
  const idOf = (r: PickRow) => r.action + r.key;
  const [picked, setPicked] = useState<Set<string>>(() => new Set(allSendable.map(idOf)));
  const resendId = (r: PickRow) => 'resend' + r.key;
  // Rows already sent can be force-sent again (e.g. after a bounce); never ticked by default.
  const toResend = shown.filter(r => r.action === 'sent' && picked.has(resendId(r))).map(resendId);
  const toSend = [...sendable.filter(r => picked.has(idOf(r))).map(idOf), ...toResend];
  const all = sendable.length > 0 && !toResend.length && toSend.length === sendable.length;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  // Quick picks change only the rows on screen.
  const setShown = (want: (r: PickRow) => boolean) => setPicked(p => {
    const n = new Set(p);
    sendable.forEach(r => { if (want(r)) n.add(idOf(r)); else n.delete(idOf(r)); });
    return n;
  });
  const setAll = (on: boolean) => setShown(() => on);
  const pickAction = (a: PickRow['action'][]) => setShown(r => a.includes(r.action));
  const has = (a: PickRow['action']) => sendable.some(r => r.action === a);
  const opts = (xs: string[]) => xs.map(x => ({ value: x, label: x }));

  return (
    <form action={sendCalendarInvites} className="inv-pick">
      <input type="hidden" name="monthId" value={monthId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {(allSendable.length > 0 || toResend.length > 0) && <input type="hidden" name="picked" value="1" />}
      {toSend.map(id => <input key={id} type="hidden" name="pick" value={id} />)}
      {(allSendable.length > 0 || toResend.length > 0) && (
        <button type="submit" className="primary inv-send" disabled={!toSend.length}>
          {all && !filtering ? `Send invites (${toSend.length})` : `Send selected (${toSend.length})`}
        </button>
      )}
      <details className="inv-preview">
        <summary>Preview recipients ({rows.length} stream{rows.length === 1 ? '' : 's'}, {people} host{people === 1 ? '' : 's'}){(filtering || !all) && allSendable.length > 0 && ` · ${toSend.length} selected`}</summary>
        <div className="inline inv-filters">
          <MultiFilter label="Brand" allLabel="All brands" noun="brands" options={opts(brandOpts)} value={brands} onChange={setBrands} />
          <MultiFilter label="Host" allLabel="All hosts" noun="hosts" options={opts(hostOpts)} value={hosts} onChange={setHosts} />
          {filtering && <>
            <span className="small muted">{shown.length} of {rows.length} shown. Only the invites shown are sent.</span>
            <button type="button" className="link small" onClick={() => { setBrands([]); setHosts([]); }}>Clear filters</button>
          </>}
        </div>
        {sendable.length > 1 && (
          <div className="inline small inv-quick">
            Select:
            <button type="button" className="link" onClick={() => setAll(true)}>All</button>
            <button type="button" className="link" onClick={() => setAll(false)}>None</button>
            {has('new') && <button type="button" className="link" onClick={() => pickAction(['new'])}>New only</button>}
            {(has('update') || has('quiet')) && <button type="button" className="link" onClick={() => pickAction(['update', 'quiet'])}>Updates only</button>}
            {has('cancel') && <button type="button" className="link" onClick={() => pickAction(['cancel'])}>Cancellations only</button>}
          </div>
        )}
        {rows.some(r => r.action === 'sent') && <p className="small muted" style={{ margin: '6px 0 0' }}>To force send an invite that was already sent (e.g. it bounced), tick its box: the host is emailed the invite again.</p>}
        <div className="table-wrap">
          <table className="compact">
            <thead><tr>
              <th style={{ width: 28 }}>{sendable.length > 0 && <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} aria-label="Select all invites" />}</th>
              <th>Stream</th><th>Invite goes to</th><th>Status</th>
            </tr></thead>
            <tbody>
              {shown.map(r => {
                const id = idOf(r);
                return (
                  <tr key={id} className={r.action !== 'sent' && !picked.has(id) ? 'inv-off' : ''}>
                    <td>{r.action !== 'sent'
                      ? <input type="checkbox" checked={picked.has(id)} onChange={() => toggle(id)} aria-label={`Send ${r.when} ${r.brand}`} />
                      : <input type="checkbox" className="inv-resend" checked={picked.has(resendId(r))} onChange={() => toggle(resendId(r))}
                          title="Force send: email this invite to the host again" aria-label={`Resend ${r.when} ${r.brand}`} />}</td>
                    <td className="nw">{r.when} &middot; {r.brand} &middot; <span className="muted">{r.platform}</span></td>
                    <td>{r.people.map(p => <div key={p.email}><strong>{p.name}</strong> <span className="muted small">{p.email}</span></div>)}</td>
                    <td className="nw">{r.action === 'sent' && picked.has(resendId(r))
                      ? <span className="inv-act update">Resend (emailed again)</span>
                      : <span className={'inv-act ' + r.action}>{ACTION[r.action]}</span>}</td>
                  </tr>
                );
              })}
              {!shown.length && <tr><td colSpan={4} className="muted">No invites for this brand and host.</td></tr>}
            </tbody>
          </table>
        </div>
      </details>
    </form>
  );
}

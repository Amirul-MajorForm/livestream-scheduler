'use client';

import { useState } from 'react';
import { sendCalendarInvites } from '@/app/admin/actions';

const ACTION = { new: 'New invite (emailed)', update: 'Update (emailed: host changed)', quiet: 'Quiet update', cancel: 'Cancellation (emailed)', sent: 'Sent, up to date' } as const;

export interface PickRow { key: string; when: string; brand: string; platform: string; action: keyof typeof ACTION; people: { name: string; email: string }[] }

/** Recipients list with a tick box per invite to send, and Send for the ticked ones. */
export default function InvitePicker({ rows, monthId, returnTo, people }: { rows: PickRow[]; monthId: number; returnTo: string; people: number }) {
  const sendable = rows.filter(r => r.action !== 'sent');
  const [picked, setPicked] = useState<Set<string>>(() => new Set(sendable.map(r => r.action + r.key)));
  const all = sendable.length > 0 && picked.size === sendable.length;
  const toggle = (id: string) => setPicked(p => { const n = new Set(p); if (n.has(id)) n.delete(id); else n.add(id); return n; });
  const setAll = (on: boolean) => setPicked(new Set(on ? sendable.map(r => r.action + r.key) : []));
  const pickAction = (a: PickRow['action'][]) => setPicked(new Set(sendable.filter(r => a.includes(r.action)).map(r => r.action + r.key)));
  const has = (a: PickRow['action']) => sendable.some(r => r.action === a);

  return (
    <form action={sendCalendarInvites} className="inv-pick">
      <input type="hidden" name="monthId" value={monthId} />
      <input type="hidden" name="returnTo" value={returnTo} />
      {sendable.length > 0 && <input type="hidden" name="picked" value="1" />}
      {[...picked].map(id => <input key={id} type="hidden" name="pick" value={id} />)}
      {sendable.length > 0 && (
        <button type="submit" className="primary inv-send" disabled={!picked.size}>
          {all ? `Send invites (${picked.size})` : `Send selected (${picked.size})`}
        </button>
      )}
      <details className="inv-preview">
        <summary>Preview recipients ({rows.length} stream{rows.length === 1 ? '' : 's'}, {people} host{people === 1 ? '' : 's'}){sendable.length > 0 && !all && ` · ${picked.size} of ${sendable.length} selected`}</summary>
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
        <div className="table-wrap">
          <table className="compact">
            <thead><tr>
              <th style={{ width: 28 }}>{sendable.length > 0 && <input type="checkbox" checked={all} onChange={e => setAll(e.target.checked)} aria-label="Select all invites" />}</th>
              <th>Stream</th><th>Invite goes to</th><th>Status</th>
            </tr></thead>
            <tbody>
              {rows.map(r => {
                const id = r.action + r.key;
                return (
                  <tr key={id} className={r.action !== 'sent' && !picked.has(id) ? 'inv-off' : ''}>
                    <td>{r.action !== 'sent' && <input type="checkbox" checked={picked.has(id)} onChange={() => toggle(id)} aria-label={`Send ${r.when} ${r.brand}`} />}</td>
                    <td className="nw">{r.when} &middot; {r.brand} &middot; <span className="muted">{r.platform}</span></td>
                    <td>{r.people.map(p => <div key={p.email}><strong>{p.name}</strong> <span className="muted small">{p.email}</span></div>)}</td>
                    <td className="nw"><span className={'inv-act ' + r.action}>{ACTION[r.action]}</span></td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </details>
    </form>
  );
}

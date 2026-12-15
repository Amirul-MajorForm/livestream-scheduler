import Link from 'next/link';
import { previewInvites, previewRecipients } from '@/lib/hostInvites';
import { fmtDate } from '@/lib/format';
import { formatTime } from '@/lib/scheduler';
import { gcalSender } from '@/lib/googleCalendar';
import { sendCalendarInvites } from '@/app/admin/actions';

const ACTION = { new: 'New invite (emailed)', update: 'Update (emailed: host changed)', quiet: 'Quiet update', cancel: 'Cancellation (emailed)', sent: 'Sent, up to date' } as const;

/** On the published version: send hosts Google Calendar invites for confirmed streams (and updates / cancellations). */
export default async function InvitesBar({ monthId, returnTo }: { monthId: number; returnTo: string }) {
  const { configured, plan, noEmail, total } = await previewInvites(monthId);
  const n = plan.create.length + plan.update.length + plan.cancel.length;
  const recipients = configured ? await previewRecipients(monthId) : [];
  const people = new Set(recipients.flatMap(r => r.people.map(p => p.email))).size;
  const parts = [plan.create.length && `${plan.create.length} new`, plan.update.length && `${plan.update.length} update${plan.update.length === 1 ? '' : 's'}`,
    plan.cancel.length && `${plan.cancel.length} cancellation${plan.cancel.length === 1 ? '' : 's'}`].filter(Boolean).join(', ');
  return (
    <div className="invites-bar">
      <div>
        <strong>Host calendar invites</strong>{' '}
        {!configured
          ? <span className="small muted">Not set up yet. <Link href="/admin/settings#invites">See Settings</Link>.</span>
          : n
            ? <span className="small">{parts} to send from {gcalSender()}</span>
            : <span className="small muted">All {total} confirmed upcoming stream{total === 1 ? '' : 's'} sent. Nothing new to send.</span>}
        {noEmail.length > 0 && <div className="small muted">No email for {noEmail.join(', ')}: give them a login on their host page to include them.</div>}
      </div>
      {configured && recipients.length > 0 && (
        <details className="inv-preview">
          <summary>Preview recipients ({recipients.length} stream{recipients.length === 1 ? '' : 's'}, {people} host{people === 1 ? '' : 's'})</summary>
          <div className="table-wrap">
            <table className="compact">
              <thead><tr><th>Stream</th><th>Invite goes to</th><th>Status</th></tr></thead>
              <tbody>
                {recipients.map(r => (
                  <tr key={r.action + r.key}>
                    <td className="nw">{fmtDate(r.date)} {formatTime(r.start)} &middot; {r.brand} &middot; <span className="muted">{r.platform}</span></td>
                    <td>{r.people.map(p => <div key={p.email}><strong>{p.name}</strong> <span className="muted small">{p.email}</span></div>)}</td>
                    <td className="nw"><span className={'inv-act ' + r.action}>{ACTION[r.action]}</span></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </details>
      )}
      {configured && n > 0 && (
        <form action={sendCalendarInvites}>
          <input type="hidden" name="monthId" value={monthId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <button type="submit" className="primary">Send invites ({n})</button>
        </form>
      )}
    </div>
  );
}

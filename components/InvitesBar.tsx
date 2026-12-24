import Link from 'next/link';
import { previewInvites, previewRecipients } from '@/lib/hostInvites';
import { fmtDate } from '@/lib/format';
import { formatTime } from '@/lib/scheduler';
import { gcalSender } from '@/lib/googleCalendar';
import { sendCalendarInvites } from '@/app/admin/actions';
import InvitePicker from './InvitePicker';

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
        <InvitePicker monthId={monthId} returnTo={returnTo} people={people}
          rows={recipients.map(r => ({ key: r.key, when: `${fmtDate(r.date)} ${formatTime(r.start)}`, brand: r.brand, platform: r.platform, action: r.action, people: r.people }))} />
      )}
      {configured && n > 0 && recipients.length === 0 && (
        <form action={sendCalendarInvites}>
          <input type="hidden" name="monthId" value={monthId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <button type="submit" className="primary">Send invites ({n})</button>
        </form>
      )}
    </div>
  );
}

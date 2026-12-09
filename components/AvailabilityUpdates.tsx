import Link from 'next/link';
import { query } from '@/lib/db';
import { fmtDate, fmtDateTime } from '@/lib/format';
import { mergeHours } from '@/lib/hours';
import { monthLabel } from '@/lib/data';
import { markAvailabilitySeen, decideAvailabilityRequest } from '@/app/admin/actions';

type Day = { date: string; hours: number[] };
type Clash = { kind: string; date: string; time: string; brand: string; platform: string };

/**
 * "Availability updates": changes hosts made to their own availability that ops haven't looked at yet,
 * with a warning when a change takes away hours a pre-planned or published stream needs.
 */
export default async function AvailabilityUpdates({ monthId, returnTo }: { monthId?: number; returnTo: string }) {
  const rows = await query(`
    SELECT c.*, h.name AS host, m.year, m.month FROM availability_changes c
      JOIN hosts h ON h.id = c.host_id JOIN months m ON m.id = c.month_id
    WHERE c.seen_at IS NULL ${monthId ? 'AND c.month_id = $1' : ''}
    ORDER BY c.at DESC LIMIT 100`, monthId ? [monthId] : []);
  const requests = await query(`
    SELECT r.*, h.name AS host, m.year, m.month FROM availability_requests r
      JOIN hosts h ON h.id = r.host_id JOIN months m ON m.id = r.month_id
    WHERE r.status = 'pending' ${monthId ? 'AND r.month_id = $1' : ''} ORDER BY r.at`, monthId ? [monthId] : []);
  const requestBox = requests.length > 0 && (
    <div className="notice warn avail-updates">
      <strong>Requests to change availability</strong> <span className="small">(after the cutoff or while locked)</span>
      <ul>
        {requests.map(r => (
          <li key={r.id} className="au-req">
            <span>
              <span className="muted small">{fmtDateTime(r.at)}</span>{' '}
              <Link href={`/admin/months/${r.month_id}?tab=availability&host=${r.host_id}`}><strong>{r.host}</strong></Link>
              {!monthId && <span className="muted small"> ({monthLabel(r.year, r.month)})</span>}
              {r.reason ? <>: &ldquo;{r.reason}&rdquo;</> : ' asked to make changes'}
            </span>
            <span className="inline au-actions">
              {(['approve', 'decline'] as const).map(d => (
                <form key={d} action={decideAvailabilityRequest}>
                  <input type="hidden" name="id" value={r.id} />
                  <input type="hidden" name="decision" value={d} />
                  <input type="hidden" name="returnTo" value={returnTo} />
                  <button type="submit" className={d === 'approve' ? 'primary small' : 'link small danger'}>{d === 'approve' ? 'Approve' : 'Decline'}</button>
                </form>
              ))}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
  if (!rows.length) return requestBox || null;
  const clashes = rows.reduce((n, r) => n + (r.conflicts as Clash[]).length, 0);
  const desc = (l: Day[]) => l.map(x => fmtDate(x.date) + ' ' + mergeHours(x.hours)).join('; ');
  return (
    <>
    {requestBox}
    <div className={'notice avail-updates ' + (clashes ? 'warn' : 'info')}>
      <form action={markAvailabilitySeen} className="au-head">
        <strong>Availability updates</strong>
        <span className="small">
          {rows.length} change{rows.length === 1 ? '' : 's'} by hosts since last checked
          {clashes > 0 && <> &middot; <b>{clashes} clash{clashes === 1 ? '' : 'es'} with planned streams</b></>}
        </span>
        <input type="hidden" name="ids" value={rows.map(r => r.id).join(',')} />
        <input type="hidden" name="returnTo" value={returnTo} />
        <button type="submit" className="link small">Mark all as seen</button>
      </form>
      <ul>
        {rows.map(r => (
          <li key={r.id}>
            <span className="muted small">{fmtDateTime(r.at)}</span>{' '}
            <Link href={`/admin/months/${r.month_id}?tab=availability&host=${r.host_id}`}><strong>{r.host}</strong></Link>
            {!monthId && <span className="muted small"> ({monthLabel(r.year, r.month)})</span>}:{' '}
            {(r.added as Day[]).length > 0 && <span className="au-add">added {desc(r.added)}</span>}
            {(r.added as Day[]).length > 0 && (r.removed as Day[]).length > 0 && '. '}
            {(r.removed as Day[]).length > 0 && <span className="au-rem">removed {desc(r.removed)}</span>}
            {(r.conflicts as Clash[]).map((c, i) => (
              <div key={i} className="au-clash">
                &#9888; Clashes with {c.kind.toLowerCase()} stream: {fmtDate(c.date)} {c.time} {c.brand} ({c.platform})
              </div>
            ))}
          </li>
        ))}
      </ul>
    </div>
    </>
  );
}

import Link from 'next/link';
import { query } from '@/lib/db';
import { monthLabel } from '@/lib/data';
import { copyCommitments } from '@/app/admin/actions';

/** Shown when a month has no commitments, so hours committed / fulfilled can't be worked out. */
export default async function NoCommitments({ monthId, returnTo, onCommitmentsTab }: { monthId: number; returnTo: string; onCommitmentsTab?: boolean }) {
  const cur = (await query('SELECT year, month FROM months WHERE id = $1', [monthId]))[0];
  if (!cur) return null;
  const others = await query(`SELECT m.id, m.year, m.month, count(c.id)::int AS n FROM months m JOIN commitments c ON c.month_id = m.id
    WHERE m.id <> $1 GROUP BY m.id ORDER BY m.year DESC, m.month DESC`, [monthId]);
  const ym = cur.year * 12 + cur.month;
  // Default to the closest earlier month that has commitments.
  const def = others.find(o => o.year * 12 + o.month < ym) ?? others[0];
  return (
    <div className="notice warn no-commitments">
      <strong>{monthLabel(cur.year, cur.month)} has no commitments yet,</strong> so committed and fulfilled hours show as 0.
      {' '}Streams uploaded from a sheet don&rsquo;t include commitments.
      {others.length > 0 && (
        <form action={copyCommitments} className="inline" style={{ marginTop: 8 }}>
          <input type="hidden" name="monthId" value={monthId} />
          <input type="hidden" name="returnTo" value={returnTo} />
          <label className="small">Copy them from</label>
          <select name="fromMonthId" defaultValue={def?.id} aria-label="Month to copy commitments from">
            {others.map(o => <option key={o.id} value={o.id}>{monthLabel(o.year, o.month)} ({o.n})</option>)}
          </select>
          <button type="submit">Copy commitments</button>
          {!onCommitmentsTab && <Link className="small" href={`/admin/months/${monthId}?tab=commitments`}>or add them on the Commitments tab</Link>}
        </form>
      )}
      {others.length === 0 && !onCommitmentsTab && <> <Link href={`/admin/months/${monthId}?tab=commitments`}>Add them on the Commitments tab.</Link></>}
    </div>
  );
}

import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { one, query, tx } from '@/lib/db';
import { logActivity } from '@/lib/activity';
import { hostAccess } from '@/lib/availabilityAccess';
import { summariseDays } from '@/lib/availSummary';
import { fmtDate, formatTime } from '@/lib/format';
import { monthRange } from '@/lib/data';

/** Replaces a host's availability for one month. Hosts may only edit their own, and only while the month is open. */
export async function PUT(req: Request) {
  const user = await getUser();
  if (!user) return NextResponse.json({ error: 'Not signed in' }, { status: 401 });
  const body = await req.json().catch(() => null);
  const hostId = Number(body?.hostId), monthId = Number(body?.monthId);
  // Each entry is one hour: hour 10 = 10-11AM ... 23 = 11PM-12MN.
  const hours: { date: string; hour: number }[] = Array.isArray(body?.hours) ? body.hours : [];
  if (!hostId || !monthId) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  if (user.role !== 'admin' && user.hostId !== hostId) return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const m = await one('SELECT * FROM months WHERE id = $1', [monthId]);
  if (!m) return NextResponse.json({ error: 'Month not found' }, { status: 404 });
  if (user.role !== 'admin' && !(await hostAccess(m as any, hostId)).canEdit)
    return NextResponse.json({ error: 'Changes for this month are closed. Use "Request to change" to ask the ops team.' }, { status: 403 });

  const { start, end } = monthRange(m.year, m.month);
  const valid = hours.filter(s => typeof s?.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(s.date) &&
    s.date >= start && s.date <= end && Number.isInteger(s.hour) && s.hour >= 10 && s.hour <= 23);

  // What changed, for the change history and the "availability updates" notice for ops.
  const old = await query('SELECT date, hour FROM availability WHERE host_id = $1 AND date BETWEEN $2 AND $3', [hostId, start, end]);
  const key = (d: unknown, h: number) => String(d).slice(0, 10) + '|' + h;
  const before = new Set(old.map(r => key(r.date, r.hour))), after = new Set(valid.map(r => key(r.date, r.hour)));
  const byDate = (keys: string[]) => {
    const m = new Map<string, number[]>();
    keys.forEach(k => { const [d, h] = k.split('|'); m.set(d, [...(m.get(d) || []), Number(h)]); });
    return [...m.entries()].sort().map(([date, hours]) => ({ date, hours: hours.sort((a, b) => a - b) }));
  };
  const added = byDate([...after].filter(k => !before.has(k))), removed = byDate([...before].filter(k => !after.has(k)));

  const submittedAt = await tx(async c => {
    await c.query('DELETE FROM availability WHERE host_id = $1 AND date BETWEEN $2 AND $3', [hostId, start, end]);
    if (valid.length) {
      const params: unknown[] = [hostId];
      const values = valid.map((s, i) => {
        params.push(s.date, s.hour);
        return `($1, $${i * 2 + 2}, $${i * 2 + 3})`;
      });
      await c.query('INSERT INTO availability(host_id, date, hour) VALUES ' + values.join(',') + ' ON CONFLICT DO NOTHING', params);
    }
    const r = await c.query(`INSERT INTO availability_submissions(host_id, month_id) VALUES ($1, $2)
      ON CONFLICT (host_id, month_id) DO UPDATE SET submitted_at = now() RETURNING submitted_at`, [hostId, monthId]);
    return r.rows[0].submitted_at;
  });
  if (added.length || removed.length) {
    const host = await one('SELECT name FROM hosts WHERE id = $1', [hostId]);
    // Streams this host is down for that now fall (partly) outside their availability.
    const streams = await query(`
      SELECT 'Pre-planned' AS kind, p.date, p.start_min, p.end_min, b.name AS brand, p.platform
        FROM preplanned_streams p JOIN brands b ON b.id = p.brand_id WHERE p.month_id = $1 AND p.host_id = $2
      UNION ALL
      SELECT 'Published schedule', s.date, s.start_min, s.end_min, s.brand, s.platform
        FROM scheduled_streams s JOIN months m ON m.published_run_id = s.run_id WHERE m.id = $1 AND s.host_id = $2 AND s.status <> 'cancelled'`, [monthId, hostId]);
    const conflicts = streams.filter(st => {
      for (let h = Math.floor(st.start_min / 60); h < Math.ceil(st.end_min / 60); h++)
        if (h >= 10 && h <= 23 && before.has(key(st.date, h)) && !after.has(key(st.date, h))) return true;
      return false;
    }).map(st => ({ kind: st.kind, date: String(st.date).slice(0, 10), time: formatTime(st.start_min) + '–' + formatTime(st.end_min % 1440 || 1440), brand: st.brand, platform: st.platform }));
    const desc = (l: { date: string; hours: number[] }[]) => summariseDays(l).map(g => `${g.hours} on ${g.days}`).join('; ');
    const parts = [added.length && 'added ' + desc(added), removed.length && 'removed ' + desc(removed)].filter(Boolean).join('. ');
    const who = user.role === 'admin' ? `${user.email} (for ${host?.name})` : user.email;
    await logActivity(`/admin/months/${monthId}`, `Availability for ${host?.name}: ${parts}` + (conflicts.length ? `. Clashes with ${conflicts.length} stream(s).` : ''), who);
    // Host changes go to ops' "Availability updates" notice; ops changes go to the host's notice.
    const byAdmin = user.role === 'admin';
    await query(`INSERT INTO availability_changes (month_id, host_id, by_email, added, removed, conflicts, by_admin, seen_at, host_seen_at)
      VALUES ($1,$2,$3,$4,$5,$6,$7, CASE WHEN $7 THEN now() END, CASE WHEN $7 THEN NULL ELSE now() END)`,
      [monthId, hostId, user.email, JSON.stringify(added), JSON.stringify(removed), JSON.stringify(conflicts), byAdmin]);
  }
  return NextResponse.json({ ok: true, count: valid.length, submittedAt });
}

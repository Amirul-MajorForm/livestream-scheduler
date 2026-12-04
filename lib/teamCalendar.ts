import { randomBytes, createHash } from 'crypto';
import { query, one } from './db';
import { streamKey } from './streamLog';
import { buildIcs, type IcsEvent } from './ics';
import { formatTime } from './format';

/** The secret in the team calendar link. Created the first time it's needed. */
export async function calendarToken(): Promise<string> {
  const row = await one(`SELECT value FROM settings WHERE key = 'calendar_token'`);
  if (row?.value) return row.value as string;
  const token = randomBytes(18).toString('base64url');
  await query(`INSERT INTO settings (key, value) VALUES ('calendar_token', $1) ON CONFLICT (key) DO NOTHING`, [JSON.stringify(token)]);
  return ((await one(`SELECT value FROM settings WHERE key = 'calendar_token'`))!.value as string);
}

export async function resetCalendarToken(userId: number) {
  const token = randomBytes(18).toString('base64url');
  await query(`INSERT INTO settings (key, value, updated_by) VALUES ('calendar_token', $1, $2)
    ON CONFLICT (key) DO UPDATE SET value = EXCLUDED.value, updated_at = now(), updated_by = EXCLUDED.updated_by`, [JSON.stringify(token), userId]);
}

/** How far back the feed goes; everything ahead is included. */
export const CALENDAR_DAYS_BACK = 120;

/**
 * Team calendar: every confirmed stream in each month's published schedule (what hosts see),
 * from CALENDAR_DAYS_BACK days ago onwards.
 */
export async function teamCalendarIcs(origin: string) {
  const [streams, admins, comments] = await Promise.all([
    query(`SELECT s.*, m.id AS month_id FROM scheduled_streams s JOIN months m ON m.published_run_id = s.run_id
      WHERE s.status = 'confirmed' AND s.date >= current_date - $1::int ORDER BY s.date, s.start_min`, [CALENDAR_DAYS_BACK]),
    query('SELECT month_id, stream_key, admin FROM stream_admins'),
    query('SELECT month_id, stream_key, body FROM stream_comments ORDER BY created_at'),
  ]);
  const adminOf = new Map(admins.map(a => [a.month_id + '#' + a.stream_key, a.admin as string]));
  const notesOf = new Map<string, string[]>();
  comments.forEach(c => { const k = c.month_id + '#' + c.stream_key; notesOf.set(k, [...(notesOf.get(k) || []), c.body]); });
  const events: IcsEvent[] = streams.map(s => {
    const key = s.month_id + '#' + streamKey(s);
    const mega = s.period === 'MEGA';
    const admin = adminOf.get(key) || '';
    const notes = notesOf.get(key) || [];
    return {
      // Same stream (date, time, brand, platform) keeps the same id, so edits update in place.
      uid: createHash('sha1').update(key).digest('hex').slice(0, 20) + '@livestream-scheduler',
      date: s.date, start_min: s.start_min, end_min: s.end_min,
      summary: `${mega ? 'MEGA ' : ''}${s.brand} · ${s.host_name || 'No host'} · ${s.platform}`,
      location: s.room || '',
      description: [
        `Host: ${s.host_name || 'No host yet'}`,
        `Brand: ${s.brand}`,
        `Platform: ${s.platform}`,
        `Time: ${formatTime(s.start_min)}–${formatTime(s.end_min % 1440)}`,
        `Period: ${mega ? 'Mega' + (s.sale ? ' (' + s.sale + ')' : '') : 'BAU'}`,
        s.room ? `Room: ${s.room}` : '',
        admin ? `Admin: ${admin}` : '',
        notes.length ? '\nComments:\n' + notes.slice(-5).map(n => '• ' + n).join('\n') : '',
      ].filter(Boolean).join('\n'),
      url: `${origin}/admin/runs/${s.run_id}#s${s.id}`,
    };
  });
  return buildIcs('MajorForm livestreams', events);
}

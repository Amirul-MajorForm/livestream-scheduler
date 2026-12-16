import { query, one } from './db';
import { getSetting } from './settings';
import { fmtDate, fmtRange } from './format';

/** Identifies a stream across schedule versions: date, start time, brand and platform. */
export const streamKey = (s: { date: string; start_min: number; brand: string; platform: string } | Record<string, any>) =>
  `${s.date}|${s.start_min}|${String(s.brand).trim().toLowerCase()}|${String(s.platform).trim().toLowerCase()}`;

/** People (by login email) allowed to change a stream's status. */
export async function statusEditors(): Promise<string[]> {
  return (await getSetting<string[]>('status_editors', [])).value.map(e => e.trim().toLowerCase()).filter(Boolean);
}
export async function canSetStatus(email: string) {
  return (await statusEditors()).includes(email.trim().toLowerCase());
}

export async function logStream(monthId: number, key: string, runId: number | null, action: string, detail: string, author: string) {
  await query('INSERT INTO stream_history (month_id, stream_key, run_id, action, detail, author) VALUES ($1,$2,$3,$4,$5,$6)',
    [monthId, key, runId, action, detail.slice(0, 1000), author]);
}

/** A stream row as stored, for logging. */
export async function streamRow(id: number, runId: number) {
  return one(`SELECT s.*, r.month_id FROM scheduled_streams s JOIN schedule_runs r ON r.id = s.run_id WHERE s.id = $1 AND s.run_id = $2`, [id, runId]);
}

/** What changed between two versions of a row, in words. */
export function describeChange(before: Record<string, any>, after: Record<string, any>) {
  const out: string[] = [];
  const when = (x: Record<string, any>) => `${fmtDate(x.date)} ${fmtRange(x.start_min, x.end_min)}`;
  if (before.date !== after.date || before.start_min !== after.start_min || before.end_min !== after.end_min) out.push(`time ${when(before)} → ${when(after)}`);
  if ((before.host_name || '') !== (after.host_name || '')) out.push(`host ${before.host_name || 'none'} → ${after.host_name || 'none'}`);
  for (const [k, label] of [['brand', 'brand'], ['platform', 'platform'], ['period', 'period'], ['sale', 'sale'], ['room', 'room']] as const) {
    if ((before[k] || '') !== (after[k] || '')) out.push(`${label} ${before[k] || 'none'} → ${after[k] || 'none'}`);
  }
  return out.join('; ') || 'no changes';
}

/** Moves comments and history to a stream's new key after its date, time, brand or platform changed. */
export async function rekey(monthId: number, from: string, to: string) {
  if (from === to) return;
  await query('UPDATE stream_comments SET stream_key = $3 WHERE month_id = $1 AND stream_key = $2', [monthId, from, to]);
  await query('UPDATE stream_history SET stream_key = $3 WHERE month_id = $1 AND stream_key = $2', [monthId, from, to]);
  // The admin moves too, unless the stream it lands on already has one.
  await query(`UPDATE stream_admins SET stream_key = $3 WHERE month_id = $1 AND stream_key = $2
    AND NOT EXISTS (SELECT 1 FROM stream_admins WHERE month_id = $1 AND stream_key = $3)`, [monthId, from, to]);
  // Devices move the same way.
  await query(`UPDATE stream_devices SET stream_key = $3 WHERE month_id = $1 AND stream_key = $2
    AND NOT EXISTS (SELECT 1 FROM stream_devices WHERE month_id = $1 AND stream_key = $3)`, [monthId, from, to]);
  // A sent calendar invite follows the stream, so moving it updates the host's invite instead of cancel + new.
  await query(`UPDATE calendar_invites SET stream_key = $3 WHERE month_id = $1 AND stream_key = $2
    AND NOT EXISTS (SELECT 1 FROM calendar_invites WHERE month_id = $1 AND stream_key = $3)`, [monthId, from, to]);
}

/** Sets (or clears, with '') who looks after a stream. Returns the previous name. */
export async function setAdmin(monthId: number, key: string, admin: string, by: string) {
  const prev = (await one('SELECT admin FROM stream_admins WHERE month_id = $1 AND stream_key = $2', [monthId, key]))?.admin ?? '';
  if (admin) await query(`INSERT INTO stream_admins (month_id, stream_key, admin, updated_by) VALUES ($1,$2,$3,$4)
      ON CONFLICT (month_id, stream_key) DO UPDATE SET admin = EXCLUDED.admin, updated_by = EXCLUDED.updated_by, updated_at = now()`, [monthId, key, admin, by]);
  else await query('DELETE FROM stream_admins WHERE month_id = $1 AND stream_key = $2', [monthId, key]);
  return prev as string;
}

/** Sets (or clears, with '') the phone or computer a stream uses. Returns the previous value. */
export async function setDevice(monthId: number, key: string, kind: 'phone' | 'computer', value: string, by: string) {
  const row = await one('SELECT phone, computer FROM stream_devices WHERE month_id = $1 AND stream_key = $2', [monthId, key]);
  const prev = (row?.[kind] ?? '') as string;
  await query(`INSERT INTO stream_devices (month_id, stream_key, ${kind}, updated_by) VALUES ($1,$2,$3,$4)
    ON CONFLICT (month_id, stream_key) DO UPDATE SET ${kind} = EXCLUDED.${kind}, updated_by = EXCLUDED.updated_by, updated_at = now()`, [monthId, key, value, by]);
  await query(`DELETE FROM stream_devices WHERE month_id = $1 AND stream_key = $2 AND phone = '' AND computer = ''`, [monthId, key]);
  return prev;
}

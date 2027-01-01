'use server';

import { after } from 'next/server';
import { logActivity } from '@/lib/activity';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import bcrypt from 'bcryptjs';
import { requireAdmin, getUser } from '@/lib/auth';
import { query, one, tx } from '@/lib/db';
import { runAndSave, importDataset, monthLabel, type MonthRow } from '@/lib/data';
import { money as fmtMoney, splitHosts } from '@/lib/earnings';
import { parseWorkbook } from '@/lib/workbook';
import { parsePlatforms } from '@/lib/scheduler';
import { parsePctInput, parseTimeInput } from '@/lib/format';
import { renameBrandEverywhere } from '@/lib/brandRename';
import { cleanCancelledBy, cancelledByLabel } from '@/lib/cancel';
import { streamKey, streamRow, logStream, rekey, describeChange, canSetStatus, setAdmin, setDevice } from '@/lib/streamLog';

const s = (f: FormData, k: string) => String(f.get(k) ?? '').trim();
const n = (f: FormData, k: string) => { const v = s(f, k); return v === '' ? null : Number(v); };
function back(path: string, msg?: string, kind: 'ok' | 'bad' = 'ok'): never {
  const [base, hash] = path.split('#');
  // Every successful change lands here with its message: keep it in the page's change history.
  if (msg && kind === 'ok') {
    const who = getUser();
    after(async () => { await logActivity(base, msg, (await who)?.email || ''); });
  }
  revalidatePath(base.split('?')[0]);
  const sep = base.includes('?') ? '&' : '?';
  // t= makes each success unique so pages can remount (reset) their add forms after it.
  redirect((msg ? `${base}${sep}${kind}=${encodeURIComponent(msg)}${kind === 'ok' ? '&t=' + Date.now() : ''}` : base) + (hash ? '#' + hash : ''));
}

/* ---------------- Months ---------------- */

export async function createMonth(f: FormData) {
  await requireAdmin();
  const [y, m] = s(f, 'ym').split('-').map(Number);
  if (!y || !m) back('/admin/months', 'Pick a month', 'bad');
  const copyFrom = n(f, 'copyFrom');
  // A month may already exist because a host opened it to enter availability early. If it has no
  // commitments or sale days yet, fill it in instead of refusing.
  const exists = await one(`SELECT id, (SELECT count(*)::int FROM commitments WHERE month_id = months.id)
      + (SELECT count(*)::int FROM sale_days WHERE month_id = months.id) AS filled FROM months WHERE year = $1 AND month = $2`, [y, m - 1]);
  if (exists && (exists.filled > 0 || !copyFrom)) back(`/admin/months/${exists.id}`, exists.filled > 0 ? 'That month already exists.' : undefined);
  const id = await tx(async c => {
    const src = copyFrom ? (await c.query('SELECT * FROM months WHERE id = $1', [copyFrom])).rows[0] : null;
    const pcts = [src?.bau_weekday_pct ?? 0.2, src?.bau_weekend_pct ?? 0.5, src?.mega_weekday_pct ?? 0.2, src?.mega_weekend_pct ?? 0.5];
    const r = exists
      ? await c.query(`UPDATE months SET bau_weekday_pct=$2, bau_weekend_pct=$3, mega_weekday_pct=$4, mega_weekend_pct=$5 WHERE id=$1 RETURNING id`, [exists.id, ...pcts])
      : await c.query(`INSERT INTO months(year, month, bau_weekday_pct, bau_weekend_pct, mega_weekday_pct, mega_weekend_pct)
      VALUES ($1,$2,$3,$4,$5,$6) RETURNING id`, [y, m - 1, ...pcts]);
    const id = r.rows[0].id as number;
    if (src) {
      await c.query(`INSERT INTO commitments(month_id, brand_id, period, sale, platform, qty, priority, sort_order)
        SELECT $1, brand_id, period, sale, platform, qty, priority, sort_order FROM commitments WHERE month_id = $2`, [id, src.id]);
      // Sale names usually repeat each month; copy them so ops only adjust the dates.
      const daysInNew = new Date(y, m, 0).getDate();
      await c.query(`INSERT INTO sale_days(month_id, name, day) SELECT $1, name, day FROM sale_days WHERE month_id = $2 AND day <= $3`, [id, src.id, daysInNew]);
    }
    return id;
  });
  back(`/admin/months/${id}`, 'Created ' + monthLabel(y, m - 1) + (copyFrom ? '. Commitments and sale days were copied: check the sale dates.' : ''));
}

export async function deleteMonth(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM months WHERE id = $1', [n(f, 'monthId')]);
  back('/admin/months', 'Month deleted');
}

export async function updateMonthRules(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  const vals = ['bau_weekday_pct', 'bau_weekend_pct', 'mega_weekday_pct', 'mega_weekend_pct'].map(k => parsePctInput(f.get(k)));
  if (vals.some(v => v == null)) back(`/admin/months/${id}?tab=setup`, 'Percentages must be between 0% and 100%', 'bad');
  await query(`UPDATE months SET bau_weekday_pct=$2, bau_weekend_pct=$3, mega_weekday_pct=$4, mega_weekend_pct=$5 WHERE id=$1`, [id, ...vals]);
  back(`/admin/months/${id}?tab=setup`, 'Rules saved');
}

export async function setAvailabilityOpen(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  await query('UPDATE months SET availability_open = $2 WHERE id = $1', [id, s(f, 'open') === 'true']);
  back(`/admin/months/${id}?tab=${s(f, 'tab') || 'availability'}`, s(f, 'open') === 'true' ? 'Hosts can now edit their availability' : 'Availability locked for hosts');
}

export async function addSaleDay(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  const name = s(f, 'name'), day = n(f, 'day');
  if (!name || !day || day < 1 || day > 31) back(`/admin/months/${id}?tab=setup`, 'Enter a sale name and day of month', 'bad');
  await query(`INSERT INTO sale_days(month_id, name, day) VALUES ($1,$2,$3) ON CONFLICT (month_id, day) DO UPDATE SET name = EXCLUDED.name`, [id, name, day]);
  back(`/admin/months/${id}?tab=setup`, 'Sale day saved');
}

export async function deleteSaleDay(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM sale_days WHERE id = $1', [n(f, 'id')]);
  back(`/admin/months/${n(f, 'monthId')}?tab=setup`, 'Sale day removed');
}

/* ---------------- Commitments ---------------- */

function readCommitment(f: FormData) {
  const period = s(f, 'period').toLowerCase();
  const platform = s(f, 'platform');
  const qty = n(f, 'qty');
  const sale = period === 'bau' ? '-' : f.getAll('sale').map(String).filter(Boolean).join(',') || s(f, 'saleText');
  const err = !n(f, 'brandId') ? 'Pick a brand' : !['bau', 'mega'].includes(period) ? 'Pick BAU or Mega'
    : !parsePlatforms(platform) ? 'Platform must be TikTok, Shopee or TikTok & Shopee'
      : qty == null || !Number.isInteger(qty) || qty < 0 ? 'Sessions must be a whole number'
        : period === 'mega' && !sale ? 'Pick at least one sale for a Mega commitment' : null;
  return { err, brandId: n(f, 'brandId'), period, sale, platform, qty, priority: n(f, 'priority') };
}

export async function addCommitment(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  const c = readCommitment(f);
  if (c.err) back(`/admin/months/${id}?tab=commitments`, c.err, 'bad');
  await query(`INSERT INTO commitments(month_id, brand_id, period, sale, platform, qty, priority, sort_order)
    VALUES ($1,$2,$3,$4,$5,$6,$7,(SELECT coalesce(max(sort_order),0)+1 FROM commitments WHERE month_id=$1))`,
    [id, c.brandId, c.period, c.sale, c.platform, c.qty, c.priority]);
  back(`/admin/months/${id}?tab=commitments`, 'Commitment added');
}

/** Saves every commitment line's sessions and priority on the Commitments tab in one go. */
export async function saveCommitments(f: FormData) {
  await requireAdmin();
  const monthId = n(f, 'monthId');
  const path = `/admin/months/${monthId}?tab=commitments`;
  const rows = await query('SELECT id, qty, priority FROM commitments WHERE month_id = $1', [monthId]);
  const changes: { id: number; qty: number; priority: number | null }[] = [];
  for (const r of rows) {
    if (!f.has('qty_' + r.id)) continue;
    const qty = n(f, 'qty_' + r.id), priority = n(f, 'priority_' + r.id);
    if (qty == null || !Number.isInteger(qty) || qty < 0) back(path, 'Sessions must be a whole number of 0 or more', 'bad');
    if (priority != null && (!Number.isInteger(priority) || priority < 1)) back(path, 'Priority must be a whole number of 1 or more', 'bad');
    if (qty !== r.qty || (priority ?? null) !== (r.priority ?? null)) changes.push({ id: r.id, qty: qty!, priority: priority ?? null });
  }
  if (!changes.length) back(path, 'Nothing changed');
  await tx(async c => { for (const ch of changes) await c.query('UPDATE commitments SET qty = $2, priority = $3 WHERE id = $1', [ch.id, ch.qty, ch.priority]); });
  back(path, `Saved ${changes.length} commitment${changes.length === 1 ? '' : 's'}`);
}

export async function deleteCommitment(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM commitments WHERE id = $1', [n(f, 'id')]);
  back(`/admin/months/${n(f, 'monthId')}?tab=commitments`, 'Commitment removed');
}

/* ---------------- Pre-planned streams ---------------- */

export async function addPreplanned(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  const path = `/admin/months/${id}?tab=preplanned`;
  const date = s(f, 'date');
  const start = parseTimeInput(f.get('start'));
  let end = parseTimeInput(f.get('end'));
  if (end === 0) end = 1440;
  const brandId = n(f, 'brandId'), platform = s(f, 'platform');
  if (!/^\d{4}-\d{2}-\d{2}$/.test(date) || start == null || end == null || end <= start || !brandId || !platform)
    back(path, 'Date, start/end time, brand and platform are required (end must be after start)', 'bad');
  const m = await one('SELECT year, month FROM months WHERE id = $1', [id]);
  if (Number(date.slice(0, 4)) !== m!.year || Number(date.slice(5, 7)) - 1 !== m!.month) back(path, 'Date must be inside this month', 'bad');
  await query(`INSERT INTO preplanned_streams(month_id, date, start_min, end_min, host_id, brand_id, period, sale, platform, room, sort_order)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,(SELECT coalesce(max(sort_order),0)+1 FROM preplanned_streams WHERE month_id=$1))`,
    [id, date, start, end, n(f, 'hostId'), brandId, s(f, 'period').toLowerCase(), s(f, 'sale'), platform, s(f, 'room')]);
  back(path, 'Pre-planned stream added');
}

export async function updatePreplannedHost(f: FormData) {
  await requireAdmin();
  await query('UPDATE preplanned_streams SET host_id = $2 WHERE id = $1', [n(f, 'id'), n(f, 'hostId')]);
  back(`/admin/months/${n(f, 'monthId')}?tab=preplanned`, 'Host updated');
}

export async function deletePreplannedMany(f: FormData) {
  await requireAdmin();
  const monthId = n(f, 'monthId');
  const ids = f.getAll('ids').map(Number).filter(Boolean);
  if (!ids.length) back(`/admin/months/${monthId}?tab=preplanned`, 'Tick at least one stream to delete', 'bad');
  const rows = await query('DELETE FROM preplanned_streams WHERE month_id = $1 AND id = ANY($2) RETURNING id', [monthId, ids]);
  back(`/admin/months/${monthId}?tab=preplanned`, `Deleted ${rows.length} pre-planned stream${rows.length === 1 ? '' : 's'}.`);
}

export async function deletePreplanned(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM preplanned_streams WHERE id = $1', [n(f, 'id')]);
  back(`/admin/months/${n(f, 'monthId')}?tab=preplanned`, 'Pre-planned stream deleted');
}

/* ---------------- Scheduling runs ---------------- */

export async function runSchedule(f: FormData) {
  const user = await requireAdmin();
  const id = n(f, 'monthId')!;
  const res = await runAndSave(id, user.id, s(f, 'label'), { keepExtraConfirmed: f.get('keepExtraConfirmed') === 'on' });
  if (!res.ok) back(`/admin/months/${id}?tab=schedule`, res.message + ' ' + res.errors.slice(0, 6).join(' | '), 'bad');
  else back(`/admin/runs/${res.runId}`, 'Scheduling complete. ' + res.message);
}

export async function publishRun(f: FormData) {
  await requireAdmin();
  const run = await one('SELECT id, month_id FROM schedule_runs WHERE id = $1', [n(f, 'runId')]);
  await query('UPDATE months SET published_run_id = $2 WHERE id = $1', [run!.month_id, run!.id]);
  // Streams that aren't in the new version: cancel their invites now (moved ones keep theirs).
  const cancelled = await cancelDroppedInvites(run!.id);
  back(`/admin/runs/${run!.id}`, 'Published. Hosts can now see their streams from this version.' + cancelled);
}

export async function unpublishMonth(f: FormData) {
  await requireAdmin();
  await query('UPDATE months SET published_run_id = NULL WHERE id = $1', [n(f, 'monthId')]);
  back(s(f, 'returnTo') || `/admin/months/${n(f, 'monthId')}?tab=schedule`, 'Unpublished. Hosts no longer see a schedule for this month.');
}

export async function deleteRun(f: FormData) {
  await requireAdmin();
  const run = await one('SELECT r.month_id, m.published_run_id = r.id AS published FROM schedule_runs r JOIN months m ON m.id = r.month_id WHERE r.id = $1', [n(f, 'runId')]);
  if (!run) back('/admin/months', 'That version no longer exists', 'bad');
  if (run.published) back(s(f, 'returnTo') || `/admin/runs/${n(f, 'runId')}`, 'This version is published. Unpublish it (or publish another version) before deleting it.', 'bad');
  await query('DELETE FROM schedule_runs WHERE id = $1', [n(f, 'runId')]);
  back(`/admin/months/${run.month_id}?tab=schedule`, 'Version deleted');
}

/** Deletes several draft versions of a month at once. The published version is never deleted. */
export async function deleteRuns(f: FormData) {
  await requireAdmin();
  const monthId = n(f, 'monthId');
  const to = `/admin/months/${monthId}?tab=schedule`;
  const ids = f.getAll('ids').map(Number).filter(Number.isInteger);
  if (!ids.length) back(to, 'Tick the versions to delete first', 'bad');
  const done = await query(`DELETE FROM schedule_runs r WHERE r.id = ANY($1::int[]) AND r.month_id = $2
      AND r.id IS DISTINCT FROM (SELECT published_run_id FROM months WHERE id = $2) RETURNING r.id`, [ids, monthId]);
  back(to, `Deleted ${done.length} draft version${done.length === 1 ? '' : 's'}` + (done.length < ids.length ? ' (the published version was kept)' : ''));
}

export async function renameRun(f: FormData) {
  await requireAdmin();
  await query('UPDATE schedule_runs SET label = $2 WHERE id = $1', [n(f, 'runId'), s(f, 'label')]);
  back(`/admin/runs/${n(f, 'runId')}`, 'Renamed');
}

export async function duplicateRun(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId');
  const newId = await tx(async c => {
    const r = await c.query(`INSERT INTO schedule_runs(month_id, label, created_by, message, stats, sections, warnings)
      SELECT month_id, 'Copy of ' || coalesce(nullif(label,''), 'version #' || id), $2, message, stats, sections, warnings FROM schedule_runs WHERE id = $1 RETURNING id`, [runId, user.id]);
    const id = r.rows[0].id;
    await c.query(`INSERT INTO scheduled_streams(run_id, date, start_min, end_min, host_id, host_name, brand, period, sale, platform, room, fixed, auto_assigned_host, edited, status, confirmed_at, cancel_reason, cancelled_at, cancelled_by)
      SELECT $2, date, start_min, end_min, host_id, host_name, brand, period, sale, platform, room, fixed, auto_assigned_host, edited, status, confirmed_at, cancel_reason, cancelled_at, cancelled_by FROM scheduled_streams WHERE run_id = $1`, [runId, id]);
    return id;
  });
  back(`/admin/runs/${newId}`, 'Copied. Edit this version freely; the original is unchanged.');
}

export async function updateStream(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId'), hostId = n(f, 'hostId');
  const before = await streamRow(Number(n(f, 'id')), Number(runId));
  const host = hostId ? await one('SELECT name FROM hosts WHERE id = $1', [hostId]) : null;
  const start = parseTimeInput(f.get('start'));
  let end = parseTimeInput(f.get('end'));
  if (end === 0) end = 1440;
  const to = returnPath(f, runId);
  const editTo = to + (to.includes('?') ? '&' : '?') + 'edit=' + n(f, 'id') + `#s${n(f, 'id')}`;
  if (start == null || end == null || end <= start) back(editTo, 'End time must be after start time', 'bad');
  const brand = s(f, 'brand'), platform = s(f, 'platform'), period = s(f, 'period').toUpperCase();
  if (!brand || !parsePlatforms(platform) || !['BAU', 'MEGA'].includes(period))
    back(editTo, 'Brand, platform and period are required', 'bad');
  // Confirmed streams can be edited too (they stay confirmed), but must keep a host.
  if (before?.status === 'confirmed' && !host) back(editTo, 'A confirmed stream needs a host. Pick one, or set it back to Tentative first.', 'bad');
  const done = await query(`UPDATE scheduled_streams SET host_id=$2, host_name=$3, room=$4, date=$5, start_min=$6, end_min=$7,
      brand=$9, platform=$10, period=$11, sale=$12, edited=TRUE
    WHERE id=$1 AND run_id=$8 RETURNING id`,
    [n(f, 'id'), hostId, host?.name ?? '', s(f, 'room'), s(f, 'date'), start, end, runId, brand, platform, period, period === 'MEGA' ? s(f, 'sale') : '']);
  if (!done.length) back(to, 'That stream is no longer in this version', 'bad');
  const after = await streamRow(Number(n(f, 'id')), Number(runId));
  if (before && after) {
    await rekeyStream(runId, before, after);
    await logStream(after.month_id, streamKey(after), runId, 'Edited', describeChange(before, after), user.email);
  }
  back(to + `#s${n(f, 'id')}`, 'Stream updated');
}

export async function deleteStream(f: FormData) {
  const user = await requireAdmin();
  const before = await streamRow(Number(n(f, 'id')), Number(n(f, 'runId')));
  const done = await query(`DELETE FROM scheduled_streams WHERE id = $1 AND run_id = $2 RETURNING id`, [n(f, 'id'), n(f, 'runId')]);
  if (!done.length) back(returnPath(f, n(f, 'runId')), 'That stream is no longer in this version', 'bad');
  if (before) await logStream(before.month_id, streamKey(before), n(f, 'runId'), 'Removed', `from this version (${before.host_name || 'no host'}${before.status === 'confirmed' ? ', was confirmed' : ''})`, user.email);
  const cancelled = before?.status === 'confirmed' ? await cancelDroppedInvites(n(f, 'runId')) : '';
  back(returnPath(f, n(f, 'runId')), 'Stream deleted.' + cancelled);
}

/** Adds a comment to a schedule row (kept with the stream across versions). */
export async function addStreamComment(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId'), id = n(f, 'id');
  const body = s(f, 'body').slice(0, 2000);
  const row = await streamRow(Number(id), Number(runId));
  const to = returnPath(f, runId);
  if (!row) back(to, 'That stream is no longer in this version', 'bad');
  if (!body) back(to + `#s${id}`, 'Write a comment first', 'bad');
  await query('INSERT INTO stream_comments (month_id, stream_key, body, author) VALUES ($1,$2,$3,$4)', [row.month_id, streamKey(row), body, user.email]);
  await logStream(row.month_id, streamKey(row), runId, 'Comment', body.length > 120 ? body.slice(0, 117) + '…' : body, user.email);
  back(to + `#s${id}`, 'Comment added');
}

/**
 * Sets who looks after a schedule row (any admin can). Called straight from the page, so it returns
 * a result instead of reloading.
 */
export async function setStreamAdmins(runId: number, id: number, names: string[]): Promise<{ ok: boolean; error?: string; admins?: string[] }> {
  const user = await requireAdmin();
  const { joinAdmins, splitAdmins } = await import('@/lib/admins');
  const value = joinAdmins((Array.isArray(names) ? names : []).map(n => String(n).replace(/\s+/g, ' ').slice(0, 40))).slice(0, 300);
  const row = await streamRow(Number(id), Number(runId));
  if (!row) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  const prev = await setAdmin(row.month_id, streamKey(row), value, user.email);
  if (prev !== value) {
    await logStream(row.month_id, streamKey(row), Number(runId), 'Admin', `${prev || 'none'} → ${value || 'none'}`, user.email);
    await logActivity(`/admin/runs/${runId}`, `Admin for ${streamLabel(row)}: ${prev || 'none'} → ${value || 'none'}`, user.email);
  }
  return { ok: true, admins: splitAdmins(value) };
}

/**
 * A stream's key fields changed (date, start, brand, platform or host): its comments, history, admin,
 * devices and invite follow it, and, in the published version, so do its entered sales and fee.
 */
async function rekeyStream(runId: number | string | null, before: any, after: any) {
  await rekey(before.month_id, streamKey(before), streamKey(after));
  const saleKey = (x: any) => [String(x.date).slice(0, 10), x.start_min, x.brand, x.platform, x.host_name || ''].join('|');
  if (runId == null || saleKey(before) === saleKey(after)) return;
  const pub = await one('SELECT published_run_id FROM months WHERE id = $1', [before.month_id]);
  if (Number(pub?.published_run_id) !== Number(runId)) return;
  // Only when no other sales entry already sits on the new key.
  await query(`UPDATE stream_sales SET date = $7, start_min = $8, brand = $9, platform = $10, host_name = $11, end_min = $12, updated_at = now()
    WHERE month_id = $1 AND date = $2 AND start_min = $3 AND brand = $4 AND platform = $5 AND host_name = $6
      AND NOT EXISTS (SELECT 1 FROM stream_sales WHERE month_id = $1 AND date = $7 AND start_min = $8 AND brand = $9 AND platform = $10 AND host_name = $11)`,
    [before.month_id, String(before.date).slice(0, 10), before.start_min, before.brand, before.platform, before.host_name || '',
     String(after.date).slice(0, 10), after.start_min, after.brand, after.platform, after.host_name || '', after.end_min]);
}

/**
 * One cell of the schedule table changed from its dropdown (host, brand, period, platform or room).
 * Works on confirmed streams too (they stay confirmed, but must keep a host). Returns a result instead of reloading.
 */
export async function setStreamField(runId: number, id: number, field: string, value: string): Promise<{ ok: boolean; error?: string }> {
  if (field === 'room') return setStreamRoom(runId, id, value);
  if (field === 'phone' || field === 'computer') return setStreamDevice(runId, id, field, value);
  const user = await requireAdmin();
  const before = await streamRow(Number(id), Number(runId));
  if (!before) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  const v = String(value ?? '').trim();
  const next: Record<string, unknown> = {};
  if (field === 'host') {
    if (!v) {
      if (before.status === 'confirmed') return { ok: false, error: 'A confirmed stream needs a host' };
      next.host_id = null; next.host_name = '';
    } else {
      const h = await one('SELECT id, name FROM hosts WHERE id = $1', [Number(v)]);
      if (!h) return { ok: false, error: 'Unknown host' };
      next.host_id = h.id; next.host_name = h.name;
    }
  } else if (field === 'brand') {
    const b = await one('SELECT name FROM brands WHERE lower(name) = lower($1)', [v]);
    if (!b) return { ok: false, error: 'Unknown brand' };
    next.brand = b.name;
  } else if (field === 'platform') {
    if (!parsePlatforms(v)) return { ok: false, error: 'Platform must be TikTok, Shopee or TikTok & Shopee' };
    next.platform = v;
  } else if (field === 'period') {
    const period = v.toUpperCase();
    if (!['BAU', 'MEGA'].includes(period)) return { ok: false, error: 'Period must be BAU or MEGA' };
    next.period = period;
    // A Mega stream takes the sale running on its date, if there is one.
    const sale = period === 'MEGA'
      ? await one('SELECT name FROM sale_days WHERE month_id = $1 AND day = $2', [before.month_id, Number(String(before.date).slice(8, 10))])
      : null;
    next.sale = period === 'MEGA' ? (before.sale || sale?.name || '') : '';
  } else return { ok: false, error: 'Unknown field' };

  const after = { ...before, ...next };
  const desc = describeChange(before, after as typeof before);
  if (desc === 'no changes') return { ok: true };
  const cols = Object.keys(next);
  await query(`UPDATE scheduled_streams SET ${cols.map((c, i) => `${c} = $${i + 3}`).join(', ')}, edited = TRUE WHERE id = $1 AND run_id = $2`,
    [id, runId, ...cols.map(c => next[c])]);
  await rekeyStream(runId, before, after as typeof before);
  await logStream(before.month_id, streamKey(after as typeof before), Number(runId), 'Edited', desc, user.email);
  await logActivity(`/admin/runs/${runId}`, `${streamLabel(before)}: ${desc}`, user.email);
  revalidatePath(`/admin/runs/${runId}`);
  return { ok: true };
}

/** Changes a stream's room from the schedule table. Returns a result instead of reloading. */
export async function setStreamRoom(runId: number, id: number, room: string): Promise<{ ok: boolean; error?: string }> {
  const user = await requireAdmin();
  const name = String(room ?? '').trim().slice(0, 60);
  const before = await streamRow(Number(id), Number(runId));
  if (!before) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  const { ROOM_EDIT_FROM } = await import('@/lib/rooms');
  if (String(before.date) < ROOM_EDIT_FROM) return { ok: false, error: 'Rooms before December 2026 stay as recorded' };
  if ((before.room || '') === name) return { ok: true };
  const done = await query(`UPDATE scheduled_streams SET room = $3, edited = TRUE WHERE id = $1 AND run_id = $2 RETURNING id`, [id, runId, name]);
  if (!done.length) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  await logStream(before.month_id, streamKey(before), Number(runId), 'Edited', `room ${before.room || 'none'} → ${name || 'none'}`, user.email);
  await logActivity(`/admin/runs/${runId}`, `Room for ${streamLabel(before)}: ${before.room || 'none'} → ${name || 'none'}`, user.email);
  revalidatePath(`/admin/runs/${runId}`);
  return { ok: true };
}

/** Sets the phone or computer a schedule row uses (from the Devices list in Settings, or none). */
async function setStreamDevice(runId: number, id: number, kind: 'phone' | 'computer', value: string): Promise<{ ok: boolean; error?: string }> {
  const user = await requireAdmin();
  const row = await streamRow(Number(id), Number(runId));
  if (!row) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  // A TikTok & Shopee stream can hold two phones, saved as "Phone 1, Phone 2".
  const parts = String(value ?? '').split(',').map(x => x.trim()).filter(Boolean);
  const names: string[] = [];
  for (const part of parts) {
    const d = await one('SELECT name FROM devices WHERE kind = $1 AND lower(name) = lower($2)', [kind, part]);
    if (!d) return { ok: false, error: `Unknown ${kind} "${part}". Add it under Brands, rooms & team first.` };
    names.push(d.name);
  }
  const name = names.join(', ');
  const prev = await setDevice(row.month_id, streamKey(row), kind, name, user.email);
  if (prev !== name) {
    const label = kind === 'phone' ? 'Phone' : 'Computer';
    await logStream(row.month_id, streamKey(row), Number(runId), 'Edited', `${kind} ${prev || 'none'} → ${name || 'none'}`, user.email);
    await logActivity(`/admin/runs/${runId}`, `${label} for ${streamLabel(row)}: ${prev || 'none'} → ${name || 'none'}`, user.email);
  }
  revalidatePath(`/admin/runs/${runId}`);
  return { ok: true };
}

/* ---------------- Suggestions from past sales ---------------- */

const hhmm = (m: number) => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');

/** Moves a stream as suggested, after checking the suggestion still stands. Returns an error or null. */
async function applyOne(runId: number, streamId: number, to: { date: string; start: number }, author: string, sugg?: import('@/lib/insights').Suggestion) {
  const { loadSuggestions } = await import('@/lib/insights');
  const sg = sugg ?? (await loadSuggestions(runId)).suggestions.find(x => x.streamId === streamId);
  const slot = sg && [sg.to, ...sg.alternatives].find(x => x.date === to.date && x.start_min === to.start);
  if (!sg || !slot) return 'That suggestion no longer applies (the schedule or availability changed). The list has been refreshed.';
  const before = await streamRow(streamId, runId);
  if (!before || before.status !== 'tentative') return 'Only tentative streams can be moved by a suggestion.';
  await query(`UPDATE scheduled_streams SET date = $3, start_min = $4, end_min = $5, room = $6, edited = TRUE WHERE id = $1 AND run_id = $2`,
    [streamId, runId, slot.date, slot.start_min, slot.end_min, slot.room]);
  const after = { ...before, date: slot.date, start_min: slot.start_min, end_min: slot.end_min, room: slot.room };
  await rekeyStream(runId, before, after);
  const reason = 'Suggested from past sales: ' + before.brand + (String(before.period).toUpperCase() === 'MEGA' ? ' Mega' : ' BAU') + ' makes about $' + Math.round(slot.gph) + '/h at ' + hhmm(slot.start_min)
    + ' on that day vs $' + Math.round(sg.from.gph) + '/h before (est. +$' + Math.round(slot.gain) + ')';
  await logStream(before.month_id, streamKey(after), runId, 'Edited', describeChange(before, after) + '. ' + reason, author);
  await query(`INSERT INTO suggestion_actions (run_id, stream_id, action, from_date, from_start, from_end, from_room, to_date, to_start, to_end, to_room, gain, reason, author)
    VALUES ($1,$2,'applied',$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
    [runId, streamId, String(before.date).slice(0, 10), before.start_min, before.end_min, before.room || '', slot.date, slot.start_min, slot.end_min, slot.room, Math.round(slot.gain), reason, author]);
  return null;
}

export async function applySuggestion(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId')!, to = returnPath(f, runId);
  const err = await applyOne(runId, n(f, 'streamId')!, { date: s(f, 'date'), start: n(f, 'start')! }, user.email);
  if (err) back(to + '#insights', err, 'bad');
  revalidatePath(`/admin/runs/${runId}`);
  back(to + '#insights', 'Stream moved as suggested. It is marked Edited and you can undo it.');
}

export async function applyHighSuggestions(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId')!, to = returnPath(f, runId);
  const { loadSuggestions } = await import('@/lib/insights');
  const list = (await loadSuggestions(runId)).suggestions.filter(x => x.confidence === 'high');
  let ok = 0;
  for (const sg of list) if (!(await applyOne(runId, sg.streamId, { date: sg.to.date, start: sg.to.start_min }, user.email, sg))) ok++;
  revalidatePath(`/admin/runs/${runId}`);
  back(to + '#insights', ok ? `Moved ${ok} stream${ok === 1 ? '' : 's'} as suggested` : 'No high-confidence suggestions to apply', ok ? 'ok' : 'bad');
}

export async function dismissSuggestion(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId')!, to = returnPath(f, runId);
  const row = await streamRow(n(f, 'streamId')!, runId);
  if (!row) back(to, 'That stream is no longer in this version', 'bad');
  await query(`INSERT INTO suggestion_actions (run_id, stream_id, action, from_date, from_start, from_end, from_room, to_date, to_start, to_end, to_room, author)
    VALUES ($1,$2,'dismissed',$3,$4,$5,$6,$7,$8,$9,'',$10)`,
    [runId, row!.id, String(row!.date).slice(0, 10), row!.start_min, row!.end_min, row!.room || '',
      s(f, 'date') || String(row!.date).slice(0, 10), n(f, 'start') ?? row!.start_min, n(f, 'end') ?? row!.end_min, user.email]);
  back(to + '#insights', 'Suggestion dismissed');
}

/** Puts a stream back where it was before an applied suggestion, if that spot is still free. */
export async function undoSuggestion(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId')!, to = returnPath(f, runId);
  const a = await one(`SELECT * FROM suggestion_actions WHERE id = $1 AND run_id = $2 AND action = 'applied'`, [n(f, 'actionId'), runId]);
  if (!a) back(to, 'Nothing to undo', 'bad');
  const cur = await streamRow(a!.stream_id, runId);
  if (!cur) back(to, 'That stream is no longer in this version', 'bad');
  const fromDate = (a!.from_date instanceof Date ? a!.from_date.toISOString() : String(a!.from_date)).slice(0, 10);
  const clash = await one(`SELECT id FROM scheduled_streams WHERE run_id = $1 AND id <> $2 AND status <> 'cancelled' AND date = $3
    AND start_min < $5 AND $4 < end_min AND (host_id = $6 OR ($7 <> '' AND lower(room) = lower($7)))`,
    [runId, cur!.id, fromDate, a!.from_start, a!.from_end, cur!.host_id, a!.from_room]);
  if (clash) back(to + '#insights', 'Can’t undo: the host or room is now taken at the original time. Edit the stream by hand instead.', 'bad');
  await query('UPDATE scheduled_streams SET date = $3, start_min = $4, end_min = $5, room = $6 WHERE id = $1 AND run_id = $2',
    [cur!.id, runId, fromDate, a!.from_start, a!.from_end, a!.from_room]);
  const after = { ...cur!, date: fromDate, start_min: a!.from_start, end_min: a!.from_end, room: a!.from_room };
  await rekeyStream(runId, cur!, after);
  await logStream(cur!.month_id, streamKey(after), runId, 'Edited', describeChange(cur!, after) + '. Undid a suggested move', user.email);
  await query(`INSERT INTO suggestion_actions (run_id, stream_id, action, from_date, from_start, from_end, from_room, to_date, to_start, to_end, to_room, author)
    VALUES ($1,$2,'undone',$3,$4,$5,$6,$7,$8,$9,$10,$11)`,
    [runId, cur!.id, String(cur!.date).slice(0, 10), cur!.start_min, cur!.end_min, cur!.room || '', fromDate, a!.from_start, a!.from_end, a!.from_room, user.email]);
  revalidatePath(`/admin/runs/${runId}`);
  back(to + '#insights', 'Move undone');
}

/* ---------------- Devices (phones and computers) ---------------- */

const DEVICE_KINDS = ['phone', 'computer'];

export async function addDevice(f: FormData) {
  await requireAdmin();
  const name = s(f, 'name').slice(0, 60), kind = s(f, 'kind');
  if (!name || !DEVICE_KINDS.includes(kind)) back('/admin/settings#devices', 'Enter a device name and pick phone or computer', 'bad');
  if (await one('SELECT id FROM devices WHERE kind = $1 AND lower(name) = lower($2)', [kind, name])) back('/admin/settings#devices', `There's already a ${kind} called ${name}`, 'bad');
  await query(`INSERT INTO devices(name, kind, sort_order) VALUES ($1, $2, (SELECT coalesce(max(sort_order),0)+1 FROM devices))`, [name, kind]);
  back('/admin/settings#devices', `${kind === 'phone' ? 'Phone' : 'Computer'} added`);
}

/** Renames a device everywhere it's used on the schedule. */
export async function renameDevice(f: FormData) {
  await requireAdmin();
  const id = n(f, 'id'), name = s(f, 'name').slice(0, 60);
  const d = await one('SELECT name, kind FROM devices WHERE id = $1', [id]);
  if (!d || !name) back('/admin/settings#devices', 'Enter a name', 'bad');
  if (d!.name === name) back('/admin/settings#devices', 'Nothing changed');
  if (await one('SELECT id FROM devices WHERE kind = $1 AND lower(name) = lower($2) AND id <> $3', [d!.kind, name, id])) back('/admin/settings#devices', `There's already a ${d!.kind} called ${name}`, 'bad');
  await tx(async c => {
    await c.query('UPDATE devices SET name = $2 WHERE id = $1', [id, name]);
    await c.query(`UPDATE stream_devices SET ${d!.kind === 'phone' ? 'phone' : 'computer'} = $2 WHERE lower(${d!.kind === 'phone' ? 'phone' : 'computer'}) = lower($1)`, [d!.name, name]);
  });
  back('/admin/settings#devices', 'Device renamed');
}

/** Removes a device from the list. Streams that used it keep the name, shown as no longer listed. */
export async function deleteDevice(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM devices WHERE id = $1', [n(f, 'id')]);
  back('/admin/settings#devices', 'Device removed');
}

/** Replaces the team calendar link (the old link stops working). */
export async function resetCalendarLink() {
  const user = await requireAdmin();
  const { resetCalendarToken } = await import('@/lib/teamCalendar');
  await resetCalendarToken(user.id);
  back('/admin/settings#calendar', 'New calendar link made. The old one no longer works; everyone needs to subscribe again.');
}

/** Who may change stream status: only someone already on the list can change the list. */
export async function saveStatusEditors(f: FormData) {
  const user = await requireAdmin();
  if (!(await canSetStatus(user.email))) back('/admin/settings', 'Only the people who can change stream status can change this list.', 'bad');
  const emails = [...new Set(s(f, 'emails').split(/[\s,;]+/).map(e => e.trim().toLowerCase()).filter(e => /^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(e)))];
  if (!emails.includes(user.email.toLowerCase())) emails.push(user.email.toLowerCase()); // never lock yourself out
  const { saveSetting } = await import('@/lib/settings');
  await saveSetting('status_editors', emails, user.id);
  back('/admin/settings', 'Saved who can change stream status');
}

/** Where to go back to after a status change: the page the form came from (same run only). */
/** "Tue 1 Dec 20:00 Blackmores (Ler)" for the change history. */
function streamLabel(r: Record<string, any>) {
  const d = new Date(String(r.date).slice(0, 10) + 'T00:00:00Z');
  const day = d.toLocaleDateString('en-GB', { weekday: 'short', day: 'numeric', month: 'short', timeZone: 'UTC' });
  const t = String(Math.floor(r.start_min / 60)).padStart(2, '0') + ':' + String(r.start_min % 60).padStart(2, '0');
  return `${day} ${t} ${r.brand}${r.host_name ? ' (' + r.host_name + ')' : ''}`;
}

function returnPath(f: FormData, runId: number | null) {
  const r = s(f, 'returnTo');
  return r.startsWith(`/admin/runs/${runId}`) ? r : `/admin/runs/${runId}`;
}

/** After a stream leaves the published schedule: cancel its calendar invite now. Returns a note for the message. */
async function cancelDroppedInvites(runId: number | null): Promise<string> {
  try {
    const m = await one('SELECT id FROM months WHERE published_run_id = $1', [runId]);
    if (!m) return '';
    const { cancelRemovedInvites } = await import('@/lib/hostInvites');
    const r = await cancelRemovedInvites(m.id);
    if (!r) return '';
    const note = r.cancelled ? ` Calendar invite${r.cancelled === 1 ? '' : 's'} cancelled for ${r.cancelled} stream${r.cancelled === 1 ? '' : 's'}.` : '';
    return note + (r.errors.length ? ' A calendar invite could not be cancelled: press Send invites to retry.' : '');
  } catch {
    return ' A calendar invite could not be cancelled: press Send invites to retry.';
  }
}

export async function setStreamStatus(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId'), status = s(f, 'status');
  if (!(await canSetStatus(user.email))) back(returnPath(f, runId), 'Only the people allowed to confirm streams can change status.', 'bad');
  if (!STATUSES.includes(status)) back(`/admin/runs/${runId}`, 'Unknown status', 'bad');
  const row = await streamRow(Number(n(f, 'id')), Number(runId));
  if (status === 'confirmed' && !row?.host_name) back(returnPath(f, runId), 'Assign a host before confirming this stream.', 'bad');
  const reason = s(f, 'reason').slice(0, 500);
  const by = cleanCancelledBy(s(f, 'cancelled_by'));
  await query(STATUS_SQL + ' WHERE id = $1 AND run_id = $2', [n(f, 'id'), runId, status, reason, by]);
  if (row && row.status !== status) await logStatus(row, runId, status, reason, user.email, false, by);
  const live = !!(await one('SELECT 1 FROM months WHERE published_run_id = $1', [runId]));
  const cancelled = status !== 'confirmed' ? await cancelDroppedInvites(runId) : '';
  back(returnPath(f, runId) + `#s${n(f, 'id')}`, status === 'confirmed'
    ? 'Confirmed. ' + (live ? 'The host sees it as confirmed.' : 'Hosts will see it once you publish this version.')
    : status === 'cancelled' ? 'Stream cancelled. It stays in the list, struck through.' + (live ? ' The host sees it as cancelled.' : '') + cancelled
    : 'Set back to tentative.' + cancelled);
}

const STATUSES = ['tentative', 'confirmed', 'cancelled'];
/** Sets status ($3) and, for a cancellation, the reason ($4) and who cancelled ($5). Callers add their WHERE (with $1, $2). */
const STATUS_SQL = `UPDATE scheduled_streams SET status = $3,
  confirmed_at = CASE WHEN $3 = 'confirmed' THEN coalesce(CASE WHEN status = 'confirmed' THEN confirmed_at END, now()) END,
  cancelled_at = CASE WHEN $3 = 'cancelled' THEN coalesce(CASE WHEN status = 'cancelled' THEN cancelled_at END, now()) END,
  cancel_reason = CASE WHEN $3 = 'cancelled' THEN $4 ELSE '' END,
  cancelled_by = CASE WHEN $3 = 'cancelled' THEN $5 ELSE '' END`;

/** History line, plus the reason as a comment so it stays with the stream across versions. */
async function logStatus(r: Record<string, any>, runId: number | null, status: string, reason: string, email: string, bulk = false, by = '') {
  const key = streamKey(r as never);
  const who = status === 'cancelled' && by ? ` (by ${cancelledByLabel(by).toLowerCase()})` : '';
  await logStream(r.month_id, key, runId, 'Status', `${r.status} \u2192 ${status}${who}${status === 'cancelled' && reason ? ': ' + reason : ''}${bulk ? ' (bulk)' : ''}`, email);
  if (status === 'cancelled' && reason) await query('INSERT INTO stream_comments (month_id, stream_key, body, author) VALUES ($1,$2,$3,$4)', [r.month_id, key, 'Cancelled: ' + reason, email]);
}

/** Analysis > Cancellations: record who cancelled a stream (e.g. one cancelled before this was asked). */
export async function setCancelledBy(f: FormData) {
  const user = await requireAdmin();
  const to = s(f, 'returnTo').startsWith('/admin') ? s(f, 'returnTo') : '/admin/analysis?tab=cancellations';
  const by = cleanCancelledBy(s(f, 'cancelled_by'));
  if (!by) back(to, 'Pick who cancelled', 'bad');
  const r = await one(`UPDATE scheduled_streams s SET cancelled_by = $2 FROM schedule_runs r WHERE s.id = $1 AND s.status = 'cancelled' AND r.id = s.run_id
    RETURNING s.*, r.month_id`, [n(f, 'id'), by]);
  if (!r) back(to, 'That stream is no longer cancelled', 'bad');
  await logStream(r!.month_id, streamKey(r as never), r!.run_id, 'Status', `Cancelled by ${cancelledByLabel(by).toLowerCase()}`, user.email);
  back(to, `Saved: cancelled by ${cancelledByLabel(by).toLowerCase()}`);
}

/** Confirms (or un-confirms) every stream id posted, e.g. all streams currently shown in the list. Streams without a host are skipped. */
export async function setManyStatus(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId'), status = s(f, 'status');
  if (!(await canSetStatus(user.email))) back(returnPath(f, runId), 'Only the people allowed to confirm streams can change status.', 'bad');
  const ids = s(f, 'ids').split(',').map(Number).filter(Boolean);
  if (!ids.length || !STATUSES.includes(status)) back(returnPath(f, runId), 'Nothing to change', 'bad');
  const reason = s(f, 'reason').slice(0, 500);
  const before = await query(`SELECT s.*, r.month_id FROM scheduled_streams s JOIN schedule_runs r ON r.id = s.run_id
    WHERE s.run_id = $1 AND s.id = ANY($2) AND s.status <> $3 AND ($3 <> 'confirmed' OR s.host_name <> '')`, [runId, ids, status]);
  const by = cleanCancelledBy(s(f, 'cancelled_by'));
  if (before.length) await query(STATUS_SQL + ' WHERE run_id = $1 AND id = ANY($2)', [runId, before.map(r => r.id), status, reason, by]);
  for (const r of before) await logStatus(r, runId, status, reason, user.email, true, by);
  const live = !!(await one('SELECT 1 FROM months WHERE published_run_id = $1', [runId]));
  const cancelled = status !== 'confirmed' ? await cancelDroppedInvites(runId) : '';
  back(returnPath(f, runId), `${before.length} stream${before.length === 1 ? '' : 's'} ${status === 'confirmed' ? 'confirmed' : status === 'cancelled' ? 'cancelled' : 'set back to tentative'}.` +
    (status === 'confirmed' && !live ? ' Hosts will see them once you publish this version.' : '') + cancelled);
}

/**
 * Bulk edit from the schedule table: the ticked rows get a new status, room and/or admin, or are removed.
 * Same rules as one-by-one: status only for the listed people, confirmed rows keep a host,
 * rooms only from December 2026 on.
 */
export async function bulkEditStreams(f: FormData) {
  const user = await requireAdmin();
  const runId = Number(n(f, 'runId'));
  const to = returnPath(f, runId);
  const ids = f.getAll('ids').map(Number).filter(Number.isInteger);
  if (!ids.length) back(to, 'Tick the rows to change first', 'bad');
  const rows = await query(`SELECT s.*, r.month_id FROM scheduled_streams s JOIN schedule_runs r ON r.id = s.run_id WHERE s.run_id = $1 AND s.id = ANY($2::int[])`, [runId, ids]);
  const done: string[] = [], skipped: string[] = [];
  const { ROOM_EDIT_FROM } = await import('@/lib/rooms');

  if (s(f, 'op') === 'remove') {
    const gone = rows;
    if (gone.length) await query(`DELETE FROM scheduled_streams WHERE run_id = $1 AND id = ANY($2::int[])`, [runId, gone.map(r => r.id)]);
    for (const r of gone) await logStream(r.month_id, streamKey(r), runId, 'Removed', `from this version (bulk, ${r.host_name || 'no host'}${r.status === 'confirmed' ? ', was confirmed' : ''})`, user.email);
    const cancelled = gone.some(r => r.status === 'confirmed') ? await cancelDroppedInvites(runId) : '';
    back(to, `Deleted ${gone.length} stream${gone.length === 1 ? '' : 's'}.` + cancelled);
  }

  // Any other column (like editing one by one). Blank / "no change" leaves it alone. Confirmed rows stay confirmed.
  const B = {
    date: s(f, 'date'), start: s(f, 'start') ? parseTimeInput(f.get('start')) : null, end: s(f, 'end') ? parseTimeInput(f.get('end')) : null,
    host: f.get('hostId') == null ? '__keep' : String(f.get('hostId')), brand: s(f, 'brand'), period: s(f, 'period').toUpperCase(),
    sale: f.get('sale') == null ? '__keep' : String(f.get('sale')), platform: s(f, 'platform'),
  };
  if ((s(f, 'start') && B.start == null) || (s(f, 'end') && B.end == null)) back(to, 'Times must be 24-hour, e.g. 20:00', 'bad');
  if (B.platform && !parsePlatforms(B.platform)) back(to, 'Platform must be TikTok, Shopee or TikTok & Shopee', 'bad');
  if (B.period && !['BAU', 'MEGA'].includes(B.period)) back(to, 'Period must be BAU or MEGA', 'bad');
  const anyField = B.date || B.start != null || B.end != null || B.host !== '__keep' || B.brand || B.period || B.sale !== '__keep' || B.platform;
  if (anyField) {
    const host = B.host && B.host !== '__keep' ? await one('SELECT id, name FROM hosts WHERE id = $1', [Number(B.host)]) : null;
    let changed = 0, locked = 0, badTime = 0;
    for (const r of rows) {
      const len = r.end_min - r.start_min;
      let start = B.start ?? r.start_min, end = B.end != null ? (B.end === 0 ? 1440 : B.end) : (B.start != null ? B.start + len : r.end_min);
      if (end <= start) { badTime++; continue; }
      const period = B.period || r.period;
      const next = {
        date: B.date || r.date, start_min: start, end_min: end,
        host_id: B.host === '__keep' ? r.host_id : host?.id ?? null, host_name: B.host === '__keep' ? r.host_name : host?.name ?? '',
        brand: B.brand || r.brand, period, platform: B.platform || r.platform,
        sale: period !== 'MEGA' ? '' : B.sale !== '__keep' ? B.sale : r.sale,
      };
      if (r.status === 'confirmed' && !next.host_name) { locked++; continue; }
      const desc = describeChange(r, { ...r, ...next });
      if (desc === 'no changes') continue;
      await query(`UPDATE scheduled_streams SET date=$3, start_min=$4, end_min=$5, host_id=$6, host_name=$7, brand=$8, period=$9, platform=$10, sale=$11, edited=TRUE
        WHERE run_id=$1 AND id=$2`,
        [runId, r.id, next.date, next.start_min, next.end_min, next.host_id, next.host_name, next.brand, next.period, next.platform, next.sale]);
      await rekeyStream(runId, r, next);
      await logStream(r.month_id, streamKey(next), runId, 'Edited', desc + ' (bulk)', user.email);
      Object.assign(r, next);
      changed++;
    }
    done.push(`edited ${changed}`);
    if (locked) skipped.push(`${locked} confirmed kept their host (a confirmed stream needs one: set it to Tentative first)`);
    if (badTime) skipped.push(`${badTime} skipped because the end would be before the start`);
  }

  // Room (rows from December 2026 on).
  const room = f.get('room');
  if (room != null && room !== '__keep') {
    const name = String(room).trim();
    const ok = rows.filter(r => String(r.date) >= ROOM_EDIT_FROM && (r.room || '') !== name);
    if (ok.length) await query(`UPDATE scheduled_streams SET room = $3, edited = TRUE WHERE run_id = $1 AND id = ANY($2::int[])`, [runId, ok.map(r => r.id), name]);
    for (const r of ok) { await logStream(r.month_id, streamKey(r), runId, 'Edited', `room ${r.room || 'none'} → ${name || 'none'} (bulk)`, user.email); r.room = name; }
    done.push(`room on ${ok.length}`);
    const locked = rows.filter(r => String(r.date) < ROOM_EDIT_FROM).length;
    if (locked) skipped.push(`${locked} before December kept their room`);
  }

  // Admins: add one person, or clear.
  const adm = s(f, 'admin');
  if (adm && adm !== '__keep') {
    const { splitAdmins, joinAdmins } = await import('@/lib/admins');
    const current = new Map((await query('SELECT stream_key, admin FROM stream_admins WHERE month_id = $1', [rows[0]?.month_id])).map(a => [a.stream_key, a.admin as string]));
    let changed = 0;
    for (const r of rows) {
      const key = streamKey(r), prev = current.get(key) || '';
      const next = adm === '__clear' ? '' : joinAdmins([...splitAdmins(prev), adm.replace(/^add:/, '')]);
      if (next === prev) continue;
      await setAdmin(r.month_id, key, next, user.email);
      await logStream(r.month_id, key, runId, 'Admin', `${prev || 'none'} → ${next || 'none'} (bulk)`, user.email);
      changed++;
    }
    done.push(adm === '__clear' ? `admins cleared on ${changed}` : `${adm.replace(/^add:/, '')} added on ${changed}`);
  }

  // Status last, so a row can be changed and confirmed in one go.
  const status = s(f, 'status');
  if (STATUSES.includes(status)) {
    if (!(await canSetStatus(user.email))) skipped.push('status not changed: only the people allowed to confirm streams can');
    else {
      const reason = s(f, 'reason').slice(0, 500);
      const ok = rows.filter(r => r.status !== status && (status !== 'confirmed' || r.host_name));
      const by = cleanCancelledBy(s(f, 'cancelled_by'));
      if (ok.length) await query(STATUS_SQL + ' WHERE run_id = $1 AND id = ANY($2::int[])', [runId, ok.map(r => r.id), status, reason, by]);
      for (const r of ok) await logStatus(r, runId, status, reason, user.email, true, by);
      done.push(`${ok.length} ${status === 'confirmed' ? 'confirmed' : status === 'cancelled' ? 'cancelled' : 'set to tentative'}`);
      const noHost = status === 'confirmed' ? rows.filter(r => r.status !== status && !r.host_name).length : 0;
      if (noHost) skipped.push(`${noHost} without a host can't be confirmed`);
    }
  }
  if (!done.length && !skipped.length) back(to, 'Choose what to change for the ticked rows', 'bad');
  const cancelled = status === 'tentative' || status === 'cancelled' ? await cancelDroppedInvites(runId) : '';
  back(to, `${rows.length} ticked: ` + (done.join(', ') || 'nothing changed') + (skipped.length ? '. ' + skipped.join('; ') : '') + '.' + cancelled, done.length ? 'ok' : 'bad');
}

export async function addStream(f: FormData) {
  const user = await requireAdmin();
  const runId = n(f, 'runId');
  const start = parseTimeInput(f.get('start'));
  let end = parseTimeInput(f.get('end'));
  if (end === 0) end = 1440;
  const hostId = n(f, 'hostId');
  const host = hostId ? await one('SELECT name FROM hosts WHERE id = $1', [hostId]) : null;
  const brand = s(f, 'brand'), platform = s(f, 'platform'), date = s(f, 'date');
  const to = returnPath(f, runId);
  if (!date || start == null || end == null || end <= start || !brand || !platform) back(to, 'Date, times, brand and platform are required', 'bad');
  const added = await query(`INSERT INTO scheduled_streams(run_id, date, start_min, end_min, host_id, host_name, brand, period, sale, platform, room, fixed, edited)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,TRUE,TRUE) RETURNING id`,
    [runId, date, start, end, hostId, host?.name ?? '', brand, s(f, 'period').toUpperCase() || 'BAU', s(f, 'sale'), platform, s(f, 'room')]);
  const run = await one('SELECT month_id FROM schedule_runs WHERE id = $1', [runId]);
  if (run) await logStream(run.month_id, streamKey({ date, start_min: start!, brand, platform }), runId, 'Added', `by hand (${host?.name || 'no host'})`, user.email);
  back(to + `#s${added[0].id}`, 'Stream added');
}

/* ---------------- Hosts ---------------- */

export async function createHost(f: FormData) {
  await requireAdmin();
  const name = s(f, 'name');
  if (!name) back('/admin/hosts', 'Enter a name', 'bad');
  const exists = await one('SELECT id FROM hosts WHERE lower(name) = lower($1)', [name]);
  if (exists) back(`/admin/hosts/${exists.id}`, 'A host with that name already exists', 'bad');
  const r = await one(`INSERT INTO hosts(name, max_streams_month, max_brand_pct, platforms, sort_order)
    VALUES ($1, 6, 0.4, 'TikTok, Shopee', (SELECT coalesce(max(sort_order),0)+1 FROM hosts)) RETURNING id`, [name]);
  back(`/admin/hosts/${r!.id}`, 'Host created. Set their brands and login below.');
}

export async function updateHost(f: FormData) {
  await requireAdmin();
  const id = n(f, 'hostId');
  const path = `/admin/hosts/${id}`;
  const name = s(f, 'name');
  const cap = n(f, 'max_streams_month');
  const brandPct = parsePctInput(f.get('max_brand_pct'));
  const platforms = f.getAll('platforms').map(String).join(', ');
  const rooms = f.getAll('rooms').map(String);
  const allRooms = (await query('SELECT name FROM rooms')).map(r => r.name);
  if (!name) back(path, 'Name is required', 'bad');
  if (cap == null || !Number.isInteger(cap) || cap < 0) back(path, 'Max streams per month must be a whole number', 'bad');
  if (brandPct == null || brandPct <= 0) back(path, 'Max % per brand must be above 0%', 'bad');
  if (!platforms) back(path, 'Pick at least one platform', 'bad');
  if (!rooms.length) back(path, 'Pick at least one room', 'bad');
  const email = s(f, 'email').toLowerCase();
  const { EMAIL_RE } = await import('@/lib/hostContacts');
  if (email && !EMAIL_RE.test(email)) back(path, 'That calendar email doesn\'t look right', 'bad');
  await tx(async c => {
    await c.query(`UPDATE hosts SET name=$2, gender=$3, max_streams_month=$4, max_brand_pct=$5, platforms=$6, allowed_rooms=$7, active=$8, email=$9, phone=$10 WHERE id=$1`,
      [id, name, s(f, 'gender'), cap, brandPct, platforms, rooms.length === allRooms.length ? null : rooms, s(f, 'active') === 'on', email, s(f, 'phone').slice(0, 40)]);
    await c.query('DELETE FROM host_brand_prefs WHERE host_id = $1', [id]);
    for (const [k, v] of f.entries()) {
      if (k.startsWith('pref_') && ['preferred', 'regular', 'excluded'].includes(String(v)))
        await c.query('INSERT INTO host_brand_prefs(host_id, brand_id, level) VALUES ($1,$2,$3)', [id, Number(k.slice(5)), String(v)]);
    }
  });
  back(path, 'Host saved');
}

export async function setHostLogin(f: FormData) {
  await requireAdmin();
  const hostId = n(f, 'hostId');
  const path = `/admin/hosts/${hostId}`;
  const email = s(f, 'email').toLowerCase();
  const password = s(f, 'password');
  if (!/^\S+@\S+\.\S+$/.test(email)) back(path, 'Enter a valid email', 'bad');
  const existing = await one('SELECT id FROM users WHERE host_id = $1', [hostId]);
  const clash = await one('SELECT id FROM users WHERE email = $1 AND (host_id IS DISTINCT FROM $2)', [email, hostId]);
  if (clash) back(path, 'That email is already used by another account', 'bad');
  if (!existing && password.length < 8) back(path, 'Set a password of at least 8 characters', 'bad');
  if (password && password.length < 8) back(path, 'Password must be at least 8 characters', 'bad');
  const host = await one('SELECT name FROM hosts WHERE id = $1', [hostId]);
  if (existing) {
    await query('UPDATE users SET email=$2, name=$3 WHERE id=$1', [existing.id, email, host!.name]);
    if (password) await query('UPDATE users SET password_hash=$2 WHERE id=$1', [existing.id, await bcrypt.hash(password, 10)]);
  } else {
    await query(`INSERT INTO users(email, name, password_hash, role, host_id) VALUES ($1,$2,$3,'host',$4)`, [email, host!.name, await bcrypt.hash(password, 10), hostId]);
  }
  back(path, password ? 'Login saved. Share the email and password with the host.' : 'Login email updated');
}

export async function removeHostLogin(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM users WHERE host_id = $1', [n(f, 'hostId')]);
  back(`/admin/hosts/${n(f, 'hostId')}`, 'Login removed');
}

export async function deleteHost(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM hosts WHERE id = $1', [n(f, 'hostId')]);
  back('/admin/hosts', 'Host deleted');
}

/* ---------------- Brands, rooms, admins ---------------- */

export async function addBrand(f: FormData) {
  await requireAdmin();
  const name = s(f, 'name');
  if (!name) back('/admin/settings', 'Enter a brand name', 'bad');
  await query(`INSERT INTO brands(name, sort_order) VALUES ($1, (SELECT coalesce(max(sort_order),0)+1 FROM brands)) ON CONFLICT DO NOTHING`, [name]);
  back('/admin/settings', 'Brand added. Set which hosts can stream it on each host’s page.');
}

/**
 * Renames a brand everywhere, so its history stays joined up: the Brands list, every schedule version,
 * sales and rate cards, the scheduler's saved summaries, planning rules, hosts' "what changed"
 * snapshots, and the stream keys that tie comments, history, admins, devices and invites to streams.
 */
export async function renameBrand(f: FormData) {
  await requireAdmin();
  const id = n(f, 'id'), name = s(f, 'name').replace(/\s+/g, ' ').slice(0, 80);
  const brand = await one('SELECT name FROM brands WHERE id = $1', [id]);
  if (!brand) back('/admin/settings', 'That brand no longer exists', 'bad');
  if (!name) back('/admin/settings', 'Enter a brand name', 'bad');
  if (name === brand.name) back('/admin/settings');
  if (await one('SELECT id FROM brands WHERE lower(name) = lower($1) AND id <> $2', [name, id])) back('/admin/settings', `There's already a brand called ${name}`, 'bad');
  const moved = await renameBrandEverywhere(String(brand.name), name, Number(id));
  back('/admin/settings', `Renamed ${brand.name} to ${name}` + (moved ? ` (updated on ${moved} stream${moved === 1 ? '' : 's'}, in every month and version)` : ''));
}

export async function deleteBrand(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM brands WHERE id = $1', [n(f, 'id')]);
  back('/admin/settings', 'Brand deleted');
}

export async function addRoom(f: FormData) {
  await requireAdmin();
  const name = s(f, 'name');
  if (!name) back('/admin/settings', 'Enter a room name', 'bad');
  await query(`INSERT INTO rooms(name, status, sort_order) VALUES ($1, 'available', (SELECT coalesce(max(sort_order),0)+1 FROM rooms)) ON CONFLICT DO NOTHING`, [name]);
  back('/admin/settings', 'Room added');
}

export async function updateRoom(f: FormData) {
  await requireAdmin();
  const status = s(f, 'status');
  if (!['available', 'unavailable', 'last resort'].includes(status)) back('/admin/settings', 'Invalid status', 'bad');
  await query('UPDATE rooms SET status = $2, sort_order = $3 WHERE id = $1', [n(f, 'id'), status, n(f, 'sort_order') ?? 0]);
  back('/admin/settings', 'Room updated');
}

/** Renames a room everywhere: the Rooms list, every schedule version, pre-planned streams and hosts' allowed rooms. */
export async function renameRoom(f: FormData) {
  await requireAdmin();
  const id = n(f, 'id'), name = s(f, 'name').replace(/\s+/g, ' ').slice(0, 60);
  const room = await one('SELECT name FROM rooms WHERE id = $1', [id]);
  if (!room) back('/admin/settings', 'That room no longer exists', 'bad');
  if (!name) back('/admin/settings', 'Enter a room name', 'bad');
  if (name === room.name) back('/admin/settings');
  if (await one('SELECT id FROM rooms WHERE lower(name) = lower($1) AND id <> $2', [name, id])) back('/admin/settings', `There's already a room called ${name}`, 'bad');
  const moved = await tx(async c => {
    await c.query('UPDATE rooms SET name = $2 WHERE id = $1', [id, name]);
    const a = await c.query('UPDATE scheduled_streams SET room = $2 WHERE lower(room) = lower($1)', [room.name, name]);
    const b = await c.query('UPDATE preplanned_streams SET room = $2 WHERE lower(room) = lower($1)', [room.name, name]);
    await c.query(`UPDATE hosts SET allowed_rooms = (SELECT array_agg(CASE WHEN lower(x) = lower($1) THEN $2 ELSE x END) FROM unnest(allowed_rooms) x)
      WHERE allowed_rooms IS NOT NULL`, [room.name, name]);
    return (a.rowCount || 0) + (b.rowCount || 0);
  });
  back('/admin/settings', `Renamed ${room.name} to ${name}` + (moved ? ` (updated on ${moved} stream${moved === 1 ? '' : 's'}, in every month and version)` : ''));
}

export async function deleteRoom(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM rooms WHERE id = $1', [n(f, 'id')]);
  back('/admin/settings', 'Room deleted');
}

export async function addAdmin(f: FormData) {
  await requireAdmin();
  const email = s(f, 'email').toLowerCase(), password = s(f, 'password');
  if (!/^\S+@\S+\.\S+$/.test(email) || password.length < 8) back('/admin/settings', 'Enter an email and a password of at least 8 characters', 'bad');
  if (await one('SELECT id FROM users WHERE email = $1', [email])) back('/admin/settings', 'That email already has an account', 'bad');
  await query(`INSERT INTO users(email, name, password_hash, role) VALUES ($1,$2,$3,'admin')`, [email, s(f, 'name'), await bcrypt.hash(password, 10)]);
  back('/admin/settings', 'Ops team member added');
}

/** Renames an ops team member (shown in change history and comments instead of their email). */
export async function renameAdmin(f: FormData) {
  await requireAdmin();
  const name = s(f, 'name').replace(/\s+/g, ' ').slice(0, 60);
  await query("UPDATE users SET name = $2 WHERE id = $1 AND role = 'admin'", [n(f, 'id'), name]);
  back('/admin/settings', name ? `Name saved: ${name}` : 'Name cleared');
}

export async function deleteAdmin(f: FormData) {
  const me = await requireAdmin();
  if (n(f, 'id') === me.id) back('/admin/settings', 'You cannot remove yourself', 'bad');
  await query("DELETE FROM users WHERE id = $1 AND role = 'admin'", [n(f, 'id')]);
  back('/admin/settings', 'Ops team member removed');
}

/* ---------------- Import ---------------- */

export async function importWorkbook(f: FormData) {
  await requireAdmin();
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) back('/admin/import', 'Choose an .xlsx file', 'bad');
  let result: Awaited<ReturnType<typeof importDataset>>;
  let warnings: string[] = [];
  try {
    const ds = await parseWorkbook(Buffer.from(await (file as File).arrayBuffer()));
    warnings = ds.warnings;
    result = await importDataset(ds);
  } catch (e) {
    back('/admin/import', 'Import failed: ' + (e as Error).message, 'bad');
    return;
  }
  back(`/admin/months/${result.monthId}`, 'Imported: ' + result.log.join('; ') + (warnings.length ? '. Warnings: ' + warnings.join(' ') : ''));
}

/* ---------------- Planning rules ---------------- */

export async function saveRulesAction(f: FormData) {
  const user = await requireAdmin();
  const { getRules, saveRules } = await import('@/lib/settings');
  const current = await getRules();
  const maxPerDay = Number(s(f, 'maxStreamsPerHostPerDay'));
  const fridayBau = s(f, 'fridayBau'), lateFemale = s(f, 'lateFemale');
  if (!Number.isInteger(maxPerDay) || maxPerDay < 1 || maxPerDay > 6) back('/admin/rules', 'Max streams per host per day must be 1 to 6', 'bad');
  if (!['avoid', 'never', 'allow'].includes(fridayBau) || !['avoid-alone', 'never', 'allow'].includes(lateFemale)) back('/admin/rules', 'Unknown option', 'bad');
  await saveRules({
    ...current,
    sameBrandDifferentPlatformOk: s(f, 'sameBrandDifferentPlatformOk') === 'yes',
    maxStreamsPerHostPerDay: maxPerDay,
    fridayBau: fridayBau as 'avoid' | 'never' | 'allow',
    lateFemale: lateFemale as 'avoid-alone' | 'never' | 'allow',
  }, user.id);
  back('/admin/rules', 'Rules saved. They apply the next time you run the scheduler.');
}

export async function addBrandPair(f: FormData) {
  const user = await requireAdmin();
  const { getRules, saveRules } = await import('@/lib/settings');
  const a = s(f, 'a'), b = s(f, 'b');
  if (!a || !b || a.toLowerCase() === b.toLowerCase()) back('/admin/rules', 'Pick two different brands', 'bad');
  const r = await getRules();
  const exists = r.brandsApart.some(([x, y]) => [x, y].map(v => v.toLowerCase()).sort().join('|') === [a, b].map(v => v.toLowerCase()).sort().join('|'));
  if (!exists) await saveRules({ ...r, brandsApart: [...r.brandsApart, [a, b]] }, user.id);
  back('/admin/rules', `${a} and ${b} will not be scheduled at the same time.`);
}

export async function removeBrandPair(f: FormData) {
  const user = await requireAdmin();
  const { getRules, saveRules } = await import('@/lib/settings');
  const r = await getRules();
  const i = n(f, 'index');
  await saveRules({ ...r, brandsApart: r.brandsApart.filter((_, j) => j !== i) }, user.id);
  back('/admin/rules', 'Brand pair removed');
}

export async function savePlanningDoc(f: FormData) {
  const user = await requireAdmin();
  const { saveSetting } = await import('@/lib/settings');
  if (f.get('op') === 'reset') {
    await saveSetting('planning_doc', null, user.id);
    back('/admin/rules', 'Description reset to the generated version');
  }
  const doc = String(f.get('doc') ?? '').slice(0, 50000);
  await saveSetting('planning_doc', doc.trim() ? doc : null, user.id);
  back('/admin/rules', 'Description saved');
}

/** Planning rules: the editable "How it decides" text for phones, laptops & rooms. */
export async function saveDeviceRulesDoc(f: FormData) {
  const user = await requireAdmin();
  const { saveSetting } = await import('@/lib/settings');
  if (f.get('op') === 'reset') {
    await saveSetting('device_rules_doc', null, user.id);
    back('/admin/rules#devices', 'Phones, laptops & rooms text reset to the original');
  }
  const doc = String(f.get('doc') ?? '').slice(0, 20000);
  await saveSetting('device_rules_doc', doc.trim() ? doc : null, user.id);
  back('/admin/rules#devices', 'Phones, laptops & rooms text saved');
}

export async function savePlannerNotes(f: FormData) {
  const user = await requireAdmin();
  const { saveSetting } = await import('@/lib/settings');
  await saveSetting('planner_notes', String(f.get('notes') ?? '').slice(0, 20000), user.id);
  back('/admin/rules', 'Notes saved');
}

/* ---------------- Payment rates ---------------- */

function rateFromForm(f: FormData) {
  const numOrNull = (k: string) => { const v = s(f, k).replace(/[$,\s]/g, ''); return v === '' ? null : Number(v); };
  const pctOf = (k: string) => { const v = s(f, k).replace(/[%\s]/g, ''); return v === '' ? 0 : Number(v) / 100; };
  const r = {
    brand: s(f, 'brand'), label: s(f, 'label'), account: s(f, 'account') || 'Brand',
    period: ['BAU', 'Mega', 'All'].includes(s(f, 'period')) ? s(f, 'period') : 'All',
    stream_type: ['tiktok', 'shopee', 'dual'].includes(s(f, 'stream_type')) ? s(f, 'stream_type') : 'tiktok',
    method: s(f, 'method') === 'split' ? 'split' : 'base_comms',
    tier: s(f, 'tier'),
    gmv_min: numOrNull('gmv_min'), gmv_max: numOrNull('gmv_max'),
    base_per_hour: numOrNull('base_per_hour') ?? 0,
    total_comms: pctOf('total_comms'), tiktok_comms: pctOf('tiktok_comms'), shopee_comms: pctOf('shopee_comms'),
    agency_comms: s(f, 'agency_comms') === '' ? 0 : pctOf('agency_comms'), // no agency share by default
    valid_from: s(f, 'valid_from') || null, valid_to: s(f, 'valid_to') || null,
    active: s(f, 'active') !== 'off',
    notes: s(f, 'notes'),
  };
  const nums = [r.gmv_min, r.gmv_max, r.base_per_hour, r.total_comms, r.tiktok_comms, r.shopee_comms, r.agency_comms];
  if (!r.brand) return { error: 'Brand is required' };
  if (nums.some(x => x != null && !isFinite(x))) return { error: 'Numbers only in the amount and % fields' };
  if (r.valid_from && r.valid_to && r.valid_to < r.valid_from) return { error: '"Valid to" is before "valid from"' };
  return { r };
}
const RATE_COLS = ['brand', 'label', 'account', 'period', 'stream_type', 'method', 'tier', 'gmv_min', 'gmv_max', 'base_per_hour',
  'total_comms', 'tiktok_comms', 'shopee_comms', 'agency_comms', 'valid_from', 'valid_to', 'active', 'notes'] as const;
const ratesBack = (f: FormData) => s(f, 'returnTo').startsWith('/admin/rates') ? s(f, 'returnTo') : '/admin/rates';

export async function addRate(f: FormData) {
  await requireAdmin();
  const { r, error } = rateFromForm(f);
  if (!r) back(ratesBack(f), error, 'bad');
  await query(`INSERT INTO rate_cards (${RATE_COLS.join(',')}) VALUES (${RATE_COLS.map((_, i) => '$' + (i + 1)).join(',')})`,
    RATE_COLS.map(k => r[k]));
  back(ratesBack(f), `Rate added for ${r.brand}`);
}

export async function updateRate(f: FormData) {
  await requireAdmin();
  const id = Number(s(f, 'id'));
  const { r, error } = rateFromForm(f);
  if (!r) back(ratesBack(f), error, 'bad');
  await query(`UPDATE rate_cards SET ${RATE_COLS.map((k, i) => `${k} = $${i + 2}`).join(', ')}, updated_at = now() WHERE id = $1`,
    [id, ...RATE_COLS.map(k => r[k])]);
  back(ratesBack(f) + '#rate-' + id, `Saved ${r.brand}${r.label ? ' ' + r.label : ''}${r.tier ? ' ' + r.tier : ''}`);
}

export async function duplicateRate(f: FormData) {
  await requireAdmin();
  const row = await one(`INSERT INTO rate_cards (${RATE_COLS.join(',')})
    SELECT ${RATE_COLS.map(k => k === 'label' ? `label || ' (copy)'` : k).join(',')} FROM rate_cards WHERE id = $1 RETURNING id`, [Number(s(f, 'id'))]);
  back(ratesBack(f) + (row ? '#rate-' + row.id : ''), 'Copied. Change the version name, dates and amounts on the new row, then Save.');
}

export async function removeRate(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM rate_cards WHERE id = $1', [Number(s(f, 'id'))]);
  back(ratesBack(f), 'Rate removed');
}

/** Fills hosts' calendar email and phone from the Master Availability Sheet's "Emails for GCal" tab. */
export async function importHostContacts(f: FormData) {
  await requireAdmin();
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) back('/admin/hosts', 'Choose the .xlsx file first', 'bad');
  const { readHostContacts, EMAIL_RE } = await import('@/lib/hostContacts');
  const { matchHost } = await import('@/lib/preplannedFile');
  let rows: Awaited<ReturnType<typeof readHostContacts>>;
  try { rows = await readHostContacts(await file.arrayBuffer()); } catch (e) { back('/admin/hosts', (e as Error).message, 'bad'); }
  const hosts = await query<{ id: number; name: string; email: string; phone: string }>('SELECT id, name, email, phone FROM hosts');
  const updated: string[] = [], unmatched: string[] = [], badEmail: string[] = [], noEmail: string[] = [];
  for (const r of rows) {
    const h = matchHost(r.name, hosts).host;
    if (!h) { unmatched.push(r.name); continue; }
    const email = EMAIL_RE.test(r.email) ? r.email : '';
    if (r.email && !email) badEmail.push(r.name);
    if (!email) noEmail.push(h.name);
    // A blank cell in the sheet never wipes what's already saved.
    const next = { email: email || h.email, phone: r.phone || h.phone };
    if (next.email !== h.email || next.phone !== h.phone) {
      await query('UPDATE hosts SET email = $2, phone = $3 WHERE id = $1', [h.id, next.email, next.phone]);
      updated.push(h.name === r.name ? h.name : `${h.name} (${r.name})`);
    }
  }
  back('/admin/hosts', `Read ${rows.length} hosts from the sheet; updated ${updated.length}` +
    (updated.length ? `: ${updated.join(', ')}` : '') +
    (unmatched.length ? `. Not matched to a host here: ${unmatched.join(', ')}` : '') +
    (noEmail.length ? `. No email in the sheet: ${noEmail.join(', ')}` : '') +
    (badEmail.length ? `. Email didn't look right: ${badEmail.join(', ')}` : ''), unmatched.length ? 'bad' : 'ok');
}

export async function importRates(f: FormData) {
  await requireAdmin();
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) back('/admin/rates', 'Choose the .xlsx file first', 'bad');
  const { readRatesWorkbook, insertRates } = await import('@/lib/rates');
  let res: Awaited<ReturnType<typeof readRatesWorkbook>>;
  const brands = (await query('SELECT name FROM brands')).map(b => b.name as string);
  try { res = await readRatesWorkbook(await file.arrayBuffer(), brands); } catch (e) { back('/admin/rates', (e as Error).message, 'bad'); }
  if (!res.rates.length) back('/admin/rates', `No rates found in the ${res.tab} tab`, 'bad');
  await insertRates(res.rates, s(f, 'mode') === 'replace');
  back('/admin/rates', `Imported ${res.rates.length} rate rows from ${res.tab}` +
    (res.renamed.length ? `. Matched to your brand names: ${res.renamed.join(', ')}` : '') +
    (res.inactive.length ? `. Switched off because they aren't in the Version tab: ${res.inactive.join(', ')}` : '') +
    (res.skipped.length ? `. Skipped ${res.skipped.length} rows with no amounts (${res.skipped.join('; ')})` : ''));
}

/** Reads an uploaded sheet and says what importing its rates would change, without saving anything. */
export async function previewRatesImport(f: FormData) {
  await requireAdmin();
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) return { ok: false as const, error: 'Choose the .xlsx file first.' };
  const { readRatesWorkbook, loadRates, diffRates } = await import('@/lib/rates');
  const brands = (await query('SELECT name FROM brands')).map(b => b.name as string);
  try {
    const res = await readRatesWorkbook(await file.arrayBuffer(), brands);
    const d = diffRates(await loadRates(), res.rates);
    return { ok: true as const, tab: res.tab, rows: res.rates.length, ...d, skipped: res.skipped, inactive: res.inactive };
  } catch (e) {
    return { ok: false as const, error: (e as Error).message };
  }
}

/* ---------------- Sales ---------------- */

export async function saveSales(f: FormData) {
  const user = await requireAdmin();
  const monthId = Number(s(f, 'monthId'));
  const m = await one('SELECT published_run_id FROM months WHERE id = $1', [monthId]);
  const returnTo = s(f, 'returnTo').startsWith('/admin/months/') ? s(f, 'returnTo') : `/admin/months/${monthId}?tab=sales`;
  if (!m?.published_run_id) back(returnTo, 'Publish a schedule first: sales are entered against published streams', 'bad');
  const ids = f.getAll('row').map(Number).filter(Boolean);
  if (!ids.length) back(returnTo, 'Nothing to save');
  const streams = await query(`SELECT id, date, start_min, end_min, host_name, brand, period, platform
    FROM scheduled_streams WHERE run_id = $1 AND id = ANY($2::int[])`, [m.published_run_id, ids]);
  const amount = (k: string) => {
    const v = s(f, k).replace(/[$,\s]/g, '');
    if (v === '') return null;
    const x = Number(v);
    return isFinite(x) && x >= 0 ? Math.round(x * 100) / 100 : NaN;
  };
  const bad: string[] = [];
  let saved = 0;
  await tx(async c => {
    for (const st of streams) {
      const tt = amount('tt_' + st.id), sp = amount('sp_' + st.id);
      if (Number.isNaN(tt) || Number.isNaN(sp)) { bad.push(`${st.brand} ${st.date}`); continue; }
      const status = s(f, 'st_' + st.id), notes = s(f, 'nt_' + st.id).slice(0, 500);
      // A fee keyed in by hand for this stream (beats Payment rates); blank = use the rates.
      const fx = amount('fx_' + st.id), fxNote = fx == null ? '' : s(f, 'fxn_' + st.id).slice(0, 300);
      if (Number.isNaN(fx)) { bad.push(`${st.brand} ${st.date} (exception fee)`); continue; }
      const keyArgs = [monthId, st.date, st.start_min, st.brand, st.platform, st.host_name || ''];
      if (tt == null && sp == null && !status && !notes && fx == null) {
        await c.query(`DELETE FROM stream_sales WHERE month_id = $1 AND date = $2 AND start_min = $3 AND brand = $4 AND platform = $5 AND host_name = $6
          AND recorded_fee IS NULL AND NOT fee_blank`, keyArgs);
        continue;
      }
      await c.query(`INSERT INTO stream_sales (month_id, date, start_min, brand, platform, host_name, end_min, period, tiktok_gmv, shopee_gmv, pay_status, notes, updated_by, fee_exception, fee_exception_note)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15)
        ON CONFLICT (month_id, date, start_min, brand, platform, host_name) DO UPDATE SET
          fee_exception = EXCLUDED.fee_exception, fee_exception_note = EXCLUDED.fee_exception_note,
          end_min = EXCLUDED.end_min, period = EXCLUDED.period, tiktok_gmv = EXCLUDED.tiktok_gmv, shopee_gmv = EXCLUDED.shopee_gmv,
          pay_status = EXCLUDED.pay_status, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = now(),
          -- a fee recorded by the sheet import stands until someone changes that stream's GMV
          recorded_fee = CASE WHEN stream_sales.tiktok_gmv IS NOT DISTINCT FROM EXCLUDED.tiktok_gmv
            AND stream_sales.shopee_gmv IS NOT DISTINCT FROM EXCLUDED.shopee_gmv THEN stream_sales.recorded_fee END,
          fee_blank = stream_sales.fee_blank AND stream_sales.tiktok_gmv IS NOT DISTINCT FROM EXCLUDED.tiktok_gmv
            AND stream_sales.shopee_gmv IS NOT DISTINCT FROM EXCLUDED.shopee_gmv`,
        [...keyArgs, st.end_min, st.period, tt, sp, status, notes, user.id, fx, fxNote]);
      saved++;
    }
  });
  if (bad.length) back(returnTo, `Saved ${saved}. Not saved because an amount isn't a number: ${bad.join(', ')}`, 'bad');
  back(returnTo, `Sales saved (${saved} stream${saved === 1 ? '' : 's'} with figures)`);
}

export async function removeSale(f: FormData) {
  await requireAdmin();
  await query('DELETE FROM stream_sales WHERE id = $1', [Number(s(f, 'id'))]);
  const returnTo = s(f, 'returnTo');
  back(returnTo.startsWith('/admin/months/') ? returnTo : '/admin/months', 'Sales entry deleted');
}

/**
 * Sales tab: a sales entry whose stream is no longer in the published schedule goes back in as a stream
 * (same date, time, host, brand, platform and period), so the sales line up with it again.
 */
export async function addSaleToSchedule(f: FormData) {
  const user = await requireAdmin();
  const returnTo = s(f, 'returnTo');
  const to = returnTo.startsWith('/admin/months/') ? returnTo : '/admin/months';
  const sale = await one('SELECT * FROM stream_sales WHERE id = $1', [Number(s(f, 'id'))]);
  if (!sale) back(to, 'That sales entry is gone', 'bad');
  const m = await one('SELECT id, published_run_id FROM months WHERE id = $1', [sale.month_id]);
  if (!m?.published_run_id) back(to, 'This month has no published schedule to add it to', 'bad');
  const hosts = splitHosts(sale.host_name);
  const host = hosts.length === 1 ? await one('SELECT id FROM hosts WHERE lower(name) = lower($1)', [hosts[0]]) : null;
  const dup = await one(`SELECT id FROM scheduled_streams WHERE run_id = $1 AND date = $2 AND start_min = $3 AND lower(brand) = lower($4) AND platform = $5 AND status <> 'cancelled'`,
    [m.published_run_id, sale.date, sale.start_min, sale.brand, sale.platform]);
  if (dup) back(to, 'There is already a stream at that time for this brand and platform', 'bad');
  await query(`INSERT INTO scheduled_streams(run_id, date, start_min, end_min, host_id, host_name, brand, period, platform, fixed, edited)
    VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,TRUE,TRUE)`,
    [m.published_run_id, sale.date, sale.start_min, sale.end_min, host?.id ?? null, sale.host_name, sale.brand, (sale.period || 'BAU').toUpperCase(), sale.platform]);
  await logStream(m.id, streamKey(sale), m.published_run_id, 'Added', `back to the schedule from its sales entry (${sale.host_name || 'no host'})`, user.email);
  const { fmtDate } = await import('@/lib/format');
  back(to, `Added to the schedule: ${sale.brand}, ${fmtDate(sale.date)}. Check its room and devices on the Schedule tab.`);
}

/** Clears the "availability updates" notice for the listed changes. */
export async function markAvailabilitySeen(f: FormData) {
  const user = await requireAdmin();
  const ids = s(f, 'ids').split(',').map(Number).filter(Number.isInteger);
  if (ids.length) await query('UPDATE availability_changes SET seen_at = now(), seen_by = $2 WHERE id = ANY($1::int[]) AND seen_at IS NULL', [ids, user.email]);
  const to = s(f, 'returnTo');
  const path = to.startsWith('/admin') ? to : '/admin';
  revalidatePath(path.split('?')[0]);
  redirect(path);
}

/** Last day hosts can change their own availability for a month (blank = no cutoff). Admins only. */
export async function setAvailabilityCutoff(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId');
  const date = s(f, 'cutoff');
  if (date && !/^\d{4}-\d{2}-\d{2}$/.test(date)) back(`/admin/months/${id}?tab=availability`, 'Pick a date', 'bad');
  await query('UPDATE months SET availability_cutoff = $2 WHERE id = $1', [id, date || null]);
  back(`/admin/months/${id}?tab=availability`, date ? `Hosts can change their availability until ${date}` : 'Cutoff removed');
}

/** Approve (host may edit for a few days) or decline a host's request to change their availability. */
export async function decideAvailabilityRequest(f: FormData) {
  const user = await requireAdmin();
  const id = n(f, 'id'), ok = s(f, 'decision') === 'approve';
  const { UNLOCK_DAYS } = await import('@/lib/availabilityAccess');
  const r = await one(`UPDATE availability_requests SET status = $2, decided_by = $3, decided_at = now(),
      until = CASE WHEN $2 = 'approved' THEN now() + make_interval(days => $4) END
    WHERE id = $1 AND status = 'pending' RETURNING month_id, (SELECT name FROM hosts WHERE id = host_id) AS host`,
    [id, ok ? 'approved' : 'declined', user.email, UNLOCK_DAYS]);
  const to = s(f, 'returnTo').startsWith('/admin') ? s(f, 'returnTo') : '/admin';
  if (!r) back(to, 'That request was already handled', 'bad');
  await logActivity(`/admin/months/${r!.month_id}`, `${ok ? 'Approved' : 'Declined'} ${r!.host}\u2019s request to change availability` + (ok ? ` (open for ${UNLOCK_DAYS} days)` : ''), user.email);
  back(to, ok ? `${r!.host} can change their availability for the next ${UNLOCK_DAYS} days` : `Declined ${r!.host}\u2019s request`);
}

/** Sends hosts Google Calendar invites (new, updated and cancelled) for a month's published schedule. */
export async function sendCalendarInvites(f: FormData) {
  await requireAdmin();
  const monthId = n(f, 'monthId');
  const to = s(f, 'returnTo').startsWith('/admin') ? s(f, 'returnTo') : `/admin/months/${monthId}`;
  const { sendInvites } = await import('@/lib/hostInvites');
  let r: Awaited<ReturnType<typeof sendInvites>>;
  // From the recipients list: only the ticked invites ("new|key", "update|key", "quiet|key", "cancel|key").
  let pick: { create: Set<string>; update: Set<string>; cancel: Set<string>; resend: Set<string> } | undefined;
  if (s(f, 'picked') === '1') {
    pick = { create: new Set(), update: new Set(), cancel: new Set(), resend: new Set() };
    for (const v of f.getAll('pick').map(String)) {
      const m = /^(new|update|quiet|cancel|resend)(.+)$/.exec(v);
      if (!m) continue;
      (m[1] === 'new' ? pick.create : m[1] === 'cancel' ? pick.cancel : m[1] === 'resend' ? pick.resend : pick.update).add(m[2]);
    }
    if (!pick.create.size && !pick.update.size && !pick.cancel.size && !pick.resend.size) back(to, 'Tick at least one invite to send', 'bad');
  }
  try { r = await sendInvites(Number(monthId), undefined, false, pick); } catch (e) { back(to, (e as Error).message, 'bad'); }
  const msg = [r!.created && `${r!.created} invite${r!.created === 1 ? '' : 's'} sent`, r!.updated && `${r!.updated} updated`, r!.cancelled && `${r!.cancelled} cancelled`, r!.resent && `${r!.resent} resent`]
    .filter(Boolean).join(', ') || 'Nothing to send';
  if (r!.errors.length) back(to, `${msg}. ${r!.errors.length} failed (press Send again to retry): ${r!.errors[0]}`, 'bad');
  back(to, `Calendar invites: ${msg}`);
}

/** Settings: moves invites sent to an older calendar onto the current one (GCAL_CALENDAR_ID). */
export async function moveInvitesAction() {
  const user = await requireAdmin();
  const { moveInvitesToCurrentCalendar } = await import('@/lib/hostInvites');
  let r: Awaited<ReturnType<typeof moveInvitesToCurrentCalendar>>;
  try { r = await moveInvitesToCurrentCalendar(); } catch (e) { back('/admin/settings#invites', (e as Error).message, 'bad'); }
  await logActivity('/admin/settings', `Moved ${r.moved} calendar invites to the current calendar`, user.email);
  back('/admin/settings#invites', `Moved ${r.moved} invite${r.moved === 1 ? '' : 's'} to the shared calendar` +
    (r.gone ? `; ${r.gone} had been deleted in Google` : '') +
    (r.errors.length ? `. ${r.errors.length} couldn't be moved: ${r.errors.slice(0, 3).join('; ')}` : ''), r.errors.length ? 'bad' : 'ok');
}

/** Settings: checks the Google Calendar connection works. */
export async function testCalendarConnection() {
  await requireAdmin();
  const { gcal, gcalSender } = await import('@/lib/googleCalendar');
  try { const c = await gcal.check(); back('/admin/settings#invites', `Connected to ${c?.summary || gcalSender()}'s calendar`); }
  catch (e) { if ((e as { digest?: string }).digest?.startsWith('NEXT_REDIRECT')) throw e; back('/admin/settings#invites', (e as Error).message, 'bad'); }
}

/** Fills an empty Commitments tab from another month (and its sale days, if this month has none). */
export async function copyCommitments(f: FormData) {
  await requireAdmin();
  const id = n(f, 'monthId'), from = n(f, 'fromMonthId');
  const ret = s(f, 'returnTo') || `/admin/months/${id}?tab=commitments`;
  if (!id || !from || id === from) back(ret, 'Pick a month to copy from', 'bad');
  const has = await one('SELECT count(*)::int AS c FROM commitments WHERE month_id = $1', [id]);
  if (has!.c > 0) back(ret, 'This month already has commitments.', 'bad');
  const [src, dst] = await Promise.all([one('SELECT * FROM months WHERE id = $1', [from]), one('SELECT * FROM months WHERE id = $1', [id])]);
  if (!src || !dst) back(ret, 'Month not found', 'bad');
  const { copied, salesCopied } = await tx(async c => {
    const r = await c.query(`INSERT INTO commitments(month_id, brand_id, period, sale, platform, qty, priority, sort_order)
      SELECT $1, brand_id, period, sale, platform, qty, priority, sort_order FROM commitments WHERE month_id = $2`, [id, from]);
    const sd = await c.query('SELECT count(*)::int AS c FROM sale_days WHERE month_id = $1', [id]);
    let salesCopied = 0;
    if (sd.rows[0].c === 0) {
      const daysInNew = new Date(dst.year, dst.month + 1, 0).getDate();
      salesCopied = (await c.query(`INSERT INTO sale_days(month_id, name, day) SELECT $1, name, day FROM sale_days WHERE month_id = $2 AND day <= $3`, [id, from, daysInNew])).rowCount ?? 0;
    }
    return { copied: r.rowCount ?? 0, salesCopied };
  });
  back(ret, `Copied ${copied} commitment${copied === 1 ? '' : 's'} from ${monthLabel(src.year, src.month)} to ${monthLabel(dst.year, dst.month)}`
    + (salesCopied ? ' with its sale days: check the sale dates.' : '. Check the session counts and that the Mega lines name this month’s sales.'));
}

/** Bulk bar on the published version: send calendar invites for the ticked streams only. */
export async function sendCalendarInvitesFor(f: FormData) {
  await requireAdmin();
  const runId = Number(n(f, 'runId'));
  const to = returnPath(f, runId);
  const ids = f.getAll('ids').map(Number).filter(Number.isInteger);
  if (!ids.length) back(to, 'Tick the streams to send invites for first', 'bad');
  const run = await one('SELECT r.month_id, m.published_run_id FROM schedule_runs r JOIN months m ON m.id = r.month_id WHERE r.id = $1', [runId]);
  if (!run || run.published_run_id !== runId) back(to, 'Invites are sent from the published version only', 'bad');
  const rows = await query('SELECT * FROM scheduled_streams WHERE run_id = $1 AND id = ANY($2::int[])', [runId, ids]);
  const { sendInvites } = await import('@/lib/hostInvites');
  let r: Awaited<ReturnType<typeof sendInvites>>;
  try { r = await sendInvites(run!.month_id, new Set(rows.map(x => streamKey(x)))); } catch (e) { back(to, (e as Error).message, 'bad'); }
  const done = r!.created + r!.updated;
  const msg = [r!.created && `${r!.created} invite${r!.created === 1 ? '' : 's'} sent`, r!.updated && `${r!.updated} updated`].filter(Boolean).join(', ') || 'Nothing to send';
  const skipped = ids.length - done - r!.errors.length;
  const note = skipped > 0 ? ` ${skipped} ticked stream${skipped === 1 ? ' was' : 's were'} skipped: already sent, not confirmed, in the past, or the host has no calendar email.` : '';
  if (r!.errors.length) back(to, `${msg}. ${r!.errors.length} failed (try again): ${r!.errors[0]}`, 'bad');
  back(to, `Calendar invites: ${msg}.${note}`);
}

/**
 * Drag and drop on the room calendar: moves a stream to another day, 2-hour slot and/or room, keeping
 * its length, host, brand and platform. Returns a result instead of reloading (the page refreshes).
 */
export async function moveStream(runId: number, id: number, date: string, startMin: number, room: string): Promise<{ ok: boolean; error?: string; message?: string }> {
  const user = await requireAdmin();
  const { START_MINS } = await import('@/lib/scheduler');
  const { ROOM_EDIT_FROM } = await import('@/lib/rooms');
  const { fmtDate, fmtRange } = await import('@/lib/format');
  const before = await streamRow(Number(id), Number(runId));
  if (!before) return { ok: false, error: 'That stream is no longer in this version. Reload the page.' };
  if (!/^\d{4}-\d{2}-\d{2}$/.test(String(date)) || String(date).slice(0, 7) !== String(before.date).slice(0, 7))
    return { ok: false, error: 'Streams can only be moved within the same month.' };
  if (!START_MINS.includes(Number(startMin))) return { ok: false, error: 'That isn\u2019t a stream slot.' };
  const roomOk = await one('SELECT 1 FROM rooms WHERE name = $1', [String(room)]);
  if (!roomOk) return { ok: false, error: 'That room doesn\u2019t exist any more. Reload the page.' };
  if (String(date) < ROOM_EDIT_FROM) return { ok: false, error: 'Older months keep their recorded rooms.' };
  const start = Number(startMin), end = start + (before.end_min - before.start_min);
  if (before.date === date && before.start_min === start && before.room === room) return { ok: true };
  // A Mega stream moved onto a sale day takes that day's sale name.
  let sale = before.sale as string, note = '';
  if (before.period === 'MEGA') {
    const m = await one('SELECT id, year, month FROM months WHERE id = $1', [before.month_id]);
    const sd = m ? await one('SELECT name FROM sale_days WHERE month_id = $1 AND day = $2', [m.id, Number(String(date).slice(8, 10))]) : null;
    if (sd) sale = sd.name;
    else if (date !== before.date) note = ` Note: ${fmtDate(date)} isn\u2019t a sale day, but this is a Mega stream.`;
  }
  await query('UPDATE scheduled_streams SET date=$3, start_min=$4, end_min=$5, room=$6, sale=$7, edited=TRUE WHERE id=$1 AND run_id=$2',
    [id, runId, date, start, end, room, sale]);
  const after = await streamRow(Number(id), Number(runId));
  if (after) {
    await rekeyStream(runId, before, after);
    await logStream(after.month_id, streamKey(after), runId, 'Moved', describeChange(before, after) + ' (dragged on the room calendar)', user.email);
  }
  revalidatePath(`/admin/runs/${runId}`);
  return { ok: true, message: `Moved ${before.brand} to ${fmtDate(date)} ${fmtRange(start, end)}, ${room}.${note}` };
}

/* ---------------- Phones, laptops & rooms: rules and auto-assign ---------------- */

/** Saves the phone, laptop and room rules from the Planning rules page (sent as JSON). */
export async function saveDeviceRules(f: FormData) {
  const user = await requireAdmin();
  const { saveSetting } = await import('@/lib/settings');
  if (s(f, 'reset') === '1') {
    await query(`DELETE FROM settings WHERE key = 'device_rules'`);
    back('/admin/rules#devices', 'Phone, laptop & room rules reset to the defaults');
  }
  let v: any;
  try { v = JSON.parse(String(f.get('rules') ?? '')); } catch { back('/admin/rules#devices', 'Couldn’t read the rules. Reload and try again.', 'bad'); }
  const str = (x: unknown) => String(x ?? '').trim().slice(0, 80);
  const list = (x: unknown) => (Array.isArray(x) ? x : []).map(str).filter(Boolean);
  const rules = {
    phones: (Array.isArray(v.phones) ? v.phones : []).map((p: any) => ({ phone: str(p.phone), laptop: str(p.laptop), brands: list(p.brands), only: !!p.only, shopee: !!p.shopee,
      ...(Array.isArray(p.tiktokBrands) || Array.isArray(p.shopeeBrands) ? { tiktokBrands: list(p.tiktokBrands), shopeeBrands: list(p.shopeeBrands) } : {}),
      lastResort: !!p.lastResort, model: str(p.model), note: String(p.note ?? '').trim().slice(0, 200) })).filter((p: any) => p.phone),
    laptopLogins: (Array.isArray(v.laptopLogins) ? v.laptopLogins : []).map((l: any) => ({ laptop: str(l.laptop), tiktokBrands: list(l.tiktokBrands), shopeeBrands: list(l.shopeeBrands),
      model: str(l.model), note: String(l.note ?? '').trim().slice(0, 200) })).filter((l: any) => l.laptop),
    spareLaptops: list(v.spareLaptops),
    shopeeGroups: (Array.isArray(v.shopeeGroups) ? v.shopeeGroups : []).map(list).filter((g: string[]) => g.length > 1),
    roomRules: (Array.isArray(v.roomRules) ? v.roomRules : []).map((r: any) => ({ brand: str(r.brand), platform: ['tiktok', 'shopee'].includes(r.platform) ? r.platform : '', rooms: list(r.rooms), prefer: str(r.prefer) }))
      .filter((r: any) => r.brand && (r.rooms.length || r.prefer)),
    noDeviceRooms: list(v.noDeviceRooms),
    noAdminRooms: list(v.noAdminRooms),
    brandDevices: (Array.isArray(v.brandDevices) ? v.brandDevices : []).map((r: any) => ({ brands: list(r.brands),
      platform: ['tiktok', 'shopee'].includes(r.platform) ? r.platform : '', keep: r.keep !== false,
      choices: (Array.isArray(r.choices) ? r.choices : []).map((c: any) => ({ phone: str(c.phone), laptop: str(c.laptop) })).filter((c: any) => c.phone || c.laptop) }))
      .filter((r: any) => r.brands.length && r.choices.length),
    hostRooms: (Array.isArray(v.hostRooms) ? v.hostRooms : []).map((h: any) => ({ host: str(h.host), room: str(h.room) })).filter((h: any) => h.host && h.room),
  };
  await saveSetting('device_rules', rules, user.id);
  back('/admin/rules#devices', 'Phone, laptop & room rules saved');
}

/** Planning rules: fills each phone's and laptop's TikTok / Shopee logins from the studio's login list. */
export async function applyDeviceLoginList() {
  const user = await requireAdmin();
  const { saveSetting } = await import('@/lib/settings');
  const { loadDeviceRules } = await import('@/lib/deviceRules');
  const { applyLoginList } = await import('@/lib/deviceLogins');
  const cfg = await loadDeviceRules();
  const { rules, missing } = applyLoginList(cfg.rules, cfg.phones, cfg.laptops, cfg.brands);
  await saveSetting('device_rules', rules, user.id);
  back('/admin/rules#devices', 'Phone & laptop logins filled in from the login list' + (missing.length ? `. Not in the device list, so skipped: ${missing.join(', ')}` : ''));
}

/**
 * The "Assign phones & rooms" button on a schedule: fills in (or redoes) phones, laptops and rooms
 * for every confirmed stream (and tentative ones too when asked), following the rules on the Planning rules page.
 */
export async function autoAssignDevices(runId: number, mode: 'fill' | 'all', apply: boolean, includeTentative = false) {
  const user = await requireAdmin();
  const run = await one('SELECT id, month_id FROM schedule_runs WHERE id = $1', [runId]);
  if (!run) return { ok: false as const, error: 'That schedule version no longer exists.' };
  const { loadDeviceRules } = await import('@/lib/deviceRules');
  const { autoAssign } = await import('@/lib/autoAssign');
  const { ROOM_EDIT_FROM } = await import('@/lib/rooms');
  const cfg = await loadDeviceRules();
  const [rows, devs, hosts] = await Promise.all([
    query(`SELECT * FROM scheduled_streams WHERE run_id = $1 AND status <> 'cancelled'`, [runId]),
    query('SELECT stream_key, phone, computer FROM stream_devices WHERE month_id = $1', [run.month_id]),
    query('SELECT id, allowed_rooms FROM hosts'),
  ]);
  const devOf = new Map(devs.map(d => [d.stream_key as string, d]));
  const streams = rows.map(r => {
    const d = devOf.get(streamKey(r));
    const date = String(r.date).slice(0, 10);
    return { id: r.id, date, start_min: r.start_min, end_min: r.end_min, brand: r.brand, platform: r.platform, host_name: r.host_name || '',
      host_id: r.host_id, room: r.room || '', phone: d?.phone || '', computer: d?.computer || '',
      target: r.status === 'confirmed' || includeTentative, roomEditable: date >= ROOM_EDIT_FROM };
  });
  const hostRooms = new Map(hosts.filter(h => h.allowed_rooms?.length).map(h => [Number(h.id), (h.allowed_rooms as string[]).map(x => x.toLowerCase())]));
  const res = autoAssign({ streams, rules: cfg.rules, phones: cfg.phones, laptops: cfg.laptops, rooms: cfg.rooms, hostRooms, mode });
  const confirmed = streams.filter(x => x.target).length;
  const count = { phone: 0, computer: 0, room: 0 };
  for (const c of res.changes) for (const k of ['phone', 'computer', 'room'] as const) if (c[k] !== undefined) count[k]++;
  if (!apply) return { ok: true as const, confirmed, count, warnings: res.warnings, applied: false };
  const byId = new Map(rows.map(r => [r.id, r]));
  for (const c of res.changes) {
    const r: Record<string, any> = { ...byId.get(c.id)!, month_id: run.month_id };
    const key = streamKey(r);
    const what: string[] = [];
    for (const kind of ['phone', 'computer'] as const) {
      if (c[kind] === undefined) continue;
      const prev = await setDevice(run.month_id, key, kind, c[kind]!, user.email);
      if (prev !== c[kind]) what.push(`${kind} ${prev || 'none'} → ${c[kind] || 'none'}`);
    }
    if (c.room !== undefined) {
      await query('UPDATE scheduled_streams SET room = $3, edited = TRUE WHERE id = $1 AND run_id = $2', [c.id, runId, c.room]);
      what.push(`room ${r.room || 'none'} → ${c.room || 'none'}`);
    }
    if (what.length) await logStream(run.month_id, key, runId, 'Edited', what.join(', ') + ' (auto-assign)', user.email);
  }
  await logActivity(`/admin/runs/${runId}`, `Auto-assigned ${count.phone} phone, ${count.computer} laptop and ${count.room} room settings across ${confirmed} ${includeTentative ? 'confirmed and tentative' : 'confirmed'} streams`, user.email);
  revalidatePath(`/admin/runs/${runId}`);
  return { ok: true as const, confirmed, count, warnings: res.warnings, applied: true };
}

/** Revenue & profit: import what clients are charged from the revenue sheet's dated Reference tab. Revenue viewers only. */
export async function importClientRates(f: FormData) {
  const { requireRevenueViewer } = await import('@/lib/revenueAccess');
  const user = await requireRevenueViewer();
  const file = f.get('file');
  if (!(file instanceof File) || !file.size) back('/admin/revenue', 'Choose the revenue sheet (.xlsx) to import', 'bad');
  const { readRatesWorkbook } = await import('@/lib/rates');
  const brands = (await query('SELECT name FROM brands')).map(b => String(b.name));
  let r: Awaited<ReturnType<typeof readRatesWorkbook>>;
  try { r = await readRatesWorkbook(await (file as File).arrayBuffer(), brands, 'client'); }
  catch (e) { back('/admin/revenue', (e as Error).message, 'bad'); }
  if (!r!.rates.length) back('/admin/revenue', `No client rates found in ${r!.tab}`, 'bad');
  const { tx } = await import('@/lib/db');
  await tx(async c => {
    await c.query('DELETE FROM client_rates');
    for (const x of r!.rates) {
      await c.query(`INSERT INTO client_rates (brand, label, account, period, stream_type, method, tier, gmv_min, gmv_max, base_per_hour, total_comms, tiktok_comms, shopee_comms)
        VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13)`,
        [x.brand, x.label, x.account, x.period, x.stream_type, x.method, x.tier, x.gmv_min, x.gmv_max, x.base_per_hour, x.total_comms, x.tiktok_comms, x.shopee_comms]);
    }
  });
  await logActivity('/admin/revenue', `Imported client rates from ${r!.tab}`, user.email);
  back('/admin/revenue', `Imported ${r!.rates.length} client rate rows from ${r!.tab}` + (r!.skipped.length ? `; skipped ${r!.skipped.length} with no numbers` : ''));
}

/**
 * Host payments: mark a host's unpaid streams in a month as Paid (optionally only one brand's).
 * Payment status belongs to the stream, so a stream shared with another host is marked Paid for both.
 */
export async function markHostPaid(f: FormData) {
  const user = await requireAdmin();
  const monthId = Number(s(f, 'monthId')), host = s(f, 'host'), brand = s(f, 'brand');
  const returnTo = s(f, 'returnTo').startsWith('/admin/payments') ? s(f, 'returnTo') : '/admin/payments';
  const m = await one<MonthRow>('SELECT * FROM months WHERE id = $1', [monthId]);
  if (!m || !host) back(returnTo, 'Nothing to mark', 'bad');
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const { loadPayLines } = await import('@/lib/hostPayments');
  const due = (await loadPayLines(m!, today)).filter(l => l.host === host && l.state === 'due' && (!brand || l.brand === brand));
  if (!due.length) back(returnTo, `${host} has nothing left to pay${brand ? ' for ' + brand : ''}`);
  await tx(async c => {
    for (const l of due) await c.query(`UPDATE stream_sales SET pay_status = 'Paid', updated_by = $7, updated_at = now()
      WHERE month_id = $1 AND date = $2 AND start_min = $3 AND brand = $4 AND platform = $5 AND host_name = $6`,
      [monthId, l.key.date, l.key.start_min, l.key.brand, l.key.platform, l.key.host_name, user.id]);
  });
  const total = due.reduce((a, l) => a + (l.fee ?? 0), 0);
  await logActivity('/admin/payments', `Marked ${host}${brand ? ' (' + brand + ')' : ''} paid: ${due.length} stream${due.length === 1 ? '' : 's'}, ${fmtMoney(total)}`, user.email);
  revalidatePath('/admin/payments');
  back(returnTo, `${host}${brand ? ' · ' + brand : ''}: ${due.length} stream${due.length === 1 ? '' : 's'} (${fmtMoney(total)}) marked Paid`);
}

/**
 * Sales tab: delete a stream from the published schedule, with any sales entered for it.
 * Submitted by the row's Delete button inside the sales form (name "del" = the stream's id).
 */
export async function deleteStreamFromSales(f: FormData) {
  const user = await requireAdmin();
  const monthId = Number(s(f, 'monthId')), id = Number(s(f, 'del'));
  const to = s(f, 'returnTo').startsWith('/admin/months/') ? s(f, 'returnTo') : `/admin/months/${monthId}?tab=sales`;
  const m = await one<MonthRow>('SELECT * FROM months WHERE id = $1', [monthId]);
  const st = m?.published_run_id ? await streamRow(id, m.published_run_id) : null;
  if (!m || !st) back(to, 'That stream is no longer in the published schedule', 'bad');
  await tx(async c => {
    await c.query('DELETE FROM scheduled_streams WHERE id = $1 AND run_id = $2', [id, m!.published_run_id]);
    await c.query('DELETE FROM stream_sales WHERE month_id = $1 AND date = $2 AND start_min = $3 AND brand = $4 AND platform = $5 AND host_name = $6',
      [monthId, st!.date, st!.start_min, st!.brand, st!.platform, st!.host_name || '']);
  });
  await logStream(st!.month_id, streamKey(st!), m!.published_run_id, 'Removed', `from the Sales tab (${st!.host_name || 'no host'}), with its sales`, user.email);
  const cancelled = st!.status === 'confirmed' ? await cancelDroppedInvites(m!.published_run_id) : '';
  const { fmtDate } = await import('@/lib/format');
  back(to, `Stream deleted: ${st!.brand}, ${fmtDate(st!.date)}${st!.host_name ? ' (' + st!.host_name + ')' : ''}.` + cancelled);
}

/* ---------- Partner sheets (push a brand's schedule into a partner's Google Sheet) ---------- */
export async function savePartnerSheet(f: FormData) {
  await requireAdmin();
  const { spreadsheetIdFrom } = await import('@/lib/partnerSheets');
  const id = spreadsheetIdFrom(s(f, 'url'));
  if (!id) back('/admin/settings#partner-sheets', 'That doesn’t look like a Google Sheets link', 'bad');
  if (!s(f, 'tab') || !s(f, 'brand')) back('/admin/settings#partner-sheets', 'Fill in the brand and the tab name', 'bad');
  await query('INSERT INTO partner_sheets(name, spreadsheet_id, tab, brand) VALUES ($1,$2,$3,$4)', [s(f, 'name'), id, s(f, 'tab'), s(f, 'brand')]);
  back('/admin/settings#partner-sheets', `Partner sheet added: ${s(f, 'name')} (${s(f, 'brand')})`);
}

export async function deletePartnerSheet(f: FormData) {
  await requireAdmin();
  const row = await one('DELETE FROM partner_sheets WHERE id = $1 RETURNING name', [n(f, 'id')]);
  back('/admin/settings#partner-sheets', `Partner sheet removed${row ? ': ' + row.name : ''}`);
}

export async function pushPartnerSheet(f: FormData) {
  const user = await requireAdmin();
  const monthId = Number(s(f, 'monthId'));
  const rt = s(f, 'returnTo');
  const to = rt.startsWith('/admin/') ? rt : `/admin/months/${monthId}?tab=schedule#partner-sheets`;
  const { pushToPartner } = await import('@/lib/partnerSheets');
  const ps = await one<import('@/lib/partnerSheets').PartnerSheet>('SELECT * FROM partner_sheets WHERE id = $1', [n(f, 'id')]);
  if (!ps) back(to, 'That partner sheet is gone', 'bad');
  let msg = '';
  try {
    const r = await pushToPartner(ps, monthId);
    msg = `Pushed ${ps.brand} to ${ps.name}: ${r.summary}.`;
    await query('UPDATE partner_sheets SET last_pushed_at = now(), last_pushed_by = $2, last_result = $3 WHERE id = $1', [ps.id, user.email, r.summary]);
  } catch (e) {
    back(to, `Couldn’t push to ${ps.name}: ${(e as Error).message}`, 'bad');
  }
  back(to, msg);
}

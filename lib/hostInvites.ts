import 'server-only';
import { createHash } from 'crypto';
import { query, one } from './db';
import { streamKey } from './streamLog';
import { formatTime } from './format';
import { splitHosts } from './earnings';
import { planInvites, localDateTime, type Wanted } from './inviteplan';
import { gcal, gcalConfigured, calendarId } from './googleCalendar';
import { todaySG } from './availabilityAccess';

/** Hosts with the address their invites go to: the login email, or the calendar email if they have no login. */
export const HOSTS_WITH_INVITE_EMAIL = `SELECT h.id, h.name, coalesce(
    (SELECT u.email FROM users u WHERE u.host_id = h.id AND u.role = 'host' ORDER BY u.id LIMIT 1),
    nullif(h.email, '')) AS email FROM hosts h`;

const TZ = 'Asia/Singapore';

/**
 * What each host should have in their calendar for a month: every confirmed stream in the published
 * schedule from today on, with all its hosts (co-hosts too). Invites go to each host's login email (calendar email if no login).
 */
async function wanted(monthId: number) {
  const m = await one('SELECT published_run_id FROM months WHERE id = $1', [monthId]);
  if (!m?.published_run_id) return { list: [] as Wanted[], noEmail: [] as string[], cancelled: new Set<string>() };
  const today = todaySG();
  const [streams, hosts, admins, cancelledRows] = await Promise.all([
    query(`SELECT * FROM scheduled_streams WHERE run_id = $1 AND status = 'confirmed' AND date >= $2 ORDER BY date, start_min`, [m.published_run_id, today]),
    query(HOSTS_WITH_INVITE_EMAIL),
    query('SELECT stream_key, admin FROM stream_admins WHERE month_id = $1', [monthId]),
    query(`SELECT date, start_min, brand, platform FROM scheduled_streams WHERE run_id = $1 AND status = 'cancelled'`, [m.published_run_id]),
  ]);
  const cancelled = new Set(cancelledRows.map(r => streamKey(r as never)));
  const byId = new Map(hosts.map(h => [h.id, h]));
  const byName = new Map(hosts.map(h => [String(h.name).toLowerCase(), h]));
  const adminOf = new Map(admins.map(a => [a.stream_key, a.admin as string]));
  const noEmail = new Set<string>();
  const list: Wanted[] = [];
  for (const s of streams) {
    const people = new Map<number, any>();
    if (s.host_id && byId.get(s.host_id)) people.set(s.host_id, byId.get(s.host_id));
    splitHosts(s.host_name).forEach(n => { const h = byName.get(n.toLowerCase()); if (h) people.set(h.id, h); });
    const attendees = [...people.values()].filter(h => h.email).map(h => String(h.email).toLowerCase()).sort();
    [...people.values()].filter(h => !h.email).forEach(h => noEmail.add(h.name));
    if (!attendees.length) continue;
    const key = streamKey(s);
    const mega = s.period === 'MEGA';
    const admin = adminOf.get(key) || '';
    const body = {
      // e.g. "Shiseido Professional x Naomi [Shopee]"; co-hosts are joined with &.
      summary: `${s.brand} x ${splitHosts(s.host_name).join(' & ') || 'Host TBC'} [${s.platform}]`,
      location: s.room || '',
      description: [
        `Host: ${s.host_name}`,
        `Brand: ${s.brand}`,
        `Platform: ${s.platform}`,
        `Time: ${formatTime(s.start_min)}–${formatTime(s.end_min % 1440)}`,
        `Period: ${mega ? 'Mega' + (s.sale ? ' (' + s.sale + ')' : '') : 'BAU'}`,
        `Room: ${s.room || 'TBC'}`,
        `Admin: ${admin || 'TBC'}`,
      ].join('\n')
        + '\n\nPlease arrive at least 15 minutes before the stream starts.'
        + '\n\nSent by the MajorForm livestream scheduler. If this time no longer works, tell the ops team.',
      start: { dateTime: localDateTime(String(s.date).slice(0, 10), s.start_min), timeZone: TZ },
      end: { dateTime: localDateTime(String(s.date).slice(0, 10), s.end_min), timeZone: TZ },
      attendees: attendees.map(email => ({ email })),
      guestsCanModify: false, guestsCanInviteOthers: false,
      reminders: { useDefault: true },
    };
    list.push({ key, date: String(s.date).slice(0, 10), attendees, body, sig: createHash('sha1').update(JSON.stringify(body)).digest('hex') });
  }
  return { list, noEmail: [...noEmail].sort(), cancelled };
}

export async function previewInvites(monthId: number) {
  const [{ list, noEmail, cancelled }, sent] = await Promise.all([
    wanted(monthId),
    query('SELECT stream_key AS key, date, sig, event_id, attendees FROM calendar_invites WHERE month_id = $1', [monthId]),
  ]);
  const plan = planInvites(list, sent.map(r => ({ ...r, date: String(r.date).slice(0, 10) })) as any, todaySG(), cancelled);
  return { configured: gcalConfigured(), plan, noEmail, total: list.length, sent: sent.map(r => ({ key: r.key as string, date: String(r.date).slice(0, 10), attendees: (r.attendees || []) as string[] })) };
}

export type RecipientRow = { key: string; date: string; start: number; brand: string; platform: string; action: 'new' | 'update' | 'quiet' | 'cancel' | 'sent'; people: { name: string; email: string }[] };

/** Who gets (or got) an invite for each upcoming stream, and what the next Send does for it. */
export async function previewRecipients(monthId: number) {
  const [{ plan, sent }, hosts, brands] = await Promise.all([
    previewInvites(monthId),
    query(`SELECT * FROM (${HOSTS_WITH_INVITE_EMAIL}) x WHERE email IS NOT NULL`),
    query('SELECT name FROM brands'),
  ]);
  const nameOf = new Map(hosts.map(h => [String(h.email).toLowerCase(), String(h.name)]));
  const brandName = new Map(brands.map(b => [String(b.name).toLowerCase(), String(b.name)]));
  const PLAT: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', 'tiktok & shopee': 'TikTok & Shopee' };
  const today = todaySG();
  const row = (key: string, date: string, attendees: string[], action: RecipientRow['action']): RecipientRow => {
    const [, start, brand, platform] = key.split('|');
    return {
      key, date, start: Number(start), brand: brandName.get(brand) ?? brand, platform: PLAT[platform] ?? platform, action,
      people: attendees.map(e => ({ email: e, name: nameOf.get(e.toLowerCase()) ?? e })),
    };
  };
  const busy = new Set<string>();
  const out: RecipientRow[] = [];
  plan.create.forEach(w => { out.push(row(w.key, w.date, w.attendees, 'new')); busy.add(w.key); });
  plan.update.forEach(w => { out.push(row(w.key, w.date, w.attendees, w.notify ? 'update' : 'quiet')); busy.add(w.key); busy.add(w.fromKey); });
  plan.cancel.forEach(c => { out.push(row(c.key, c.date, c.attendees || [], 'cancel')); busy.add(c.key); });
  sent.filter(r => !busy.has(r.key) && r.date >= today).forEach(r => out.push(row(r.key, r.date, r.attendees, 'sent')));
  return out.sort((a, b) => a.date.localeCompare(b.date) || a.start - b.start);
}

/** Per stream key: 'sent' (invite up to date) or 'pending' (new or changed, not sent yet). */
export async function inviteStatus(monthId: number) {
  const [{ configured, plan }, sent] = await Promise.all([
    previewInvites(monthId),
    query('SELECT stream_key FROM calendar_invites WHERE month_id = $1', [monthId]),
  ]);
  const out = new Map<string, 'sent' | 'pending'>();
  if (!configured) return out;
  sent.forEach(r => out.set(r.stream_key, 'sent'));
  [...plan.create, ...plan.update].forEach(w => out.set(w.key, 'pending'));
  return out;
}

/**
 * Sends what changed to Google; each step is saved as it goes, so a failure part-way can simply be re-run.
 * With onlyKeys, sends just the new and changed invites for those streams (no cancellations).
 */
export async function sendInvites(monthId: number, onlyKeys?: Set<string>, cancelOnly = false,
  pick?: { create: Set<string>; update: Set<string>; cancel: Set<string>; resend?: Set<string> }) {
  const { plan } = await previewInvites(monthId);
  // Only the invites ticked in the recipients list.
  if (pick) {
    plan.create = plan.create.filter(w => pick.create.has(w.key));
    plan.update = plan.update.filter(w => pick.update.has(w.key));
    plan.cancel = plan.cancel.filter(c => pick.cancel.has(c.key));
  }
  if (cancelOnly) { plan.create = []; plan.update = []; }
  if (onlyKeys) {
    plan.create = plan.create.filter(w => onlyKeys.has(w.key));
    plan.update = plan.update.filter(w => onlyKeys.has(w.key));
    plan.cancel = [];
  }
  const done = { created: 0, updated: 0, cancelled: 0, resent: 0 }, errors: string[] = [];
  const cal = calendarId();
  const calOf = new Map((await query('SELECT stream_key, calendar_id FROM calendar_invites WHERE month_id = $1', [monthId]))
    .map(r => [r.stream_key as string, (r.calendar_id as string) || 'primary']));
  for (const w of plan.create) {
    try {
      const ev = await gcal.insert(w.body);
      await query(`INSERT INTO calendar_invites (month_id, stream_key, date, event_id, attendees, sig, calendar_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
        ON CONFLICT (month_id, stream_key) DO UPDATE SET event_id = EXCLUDED.event_id, date = EXCLUDED.date, attendees = EXCLUDED.attendees, sig = EXCLUDED.sig, calendar_id = EXCLUDED.calendar_id, updated_at = now()`,
        [monthId, w.key, w.date, ev.id, w.attendees, w.sig, cal]);
      done.created++;
    } catch (e) { errors.push(`${w.key}: ${(e as Error).message}`); }
  }
  for (const w of plan.update) {
    try {
      try {
        // An invite still on an older calendar moves to the current one first (quietly), then updates.
        const from = calOf.get(w.fromKey) || 'primary';
        if (from !== cal) await gcal.move(w.event_id, from, cal);
        await gcal.patch(w.event_id, w.body, w.notify, cal);
      } catch (e) {
        // Deleted by hand in Google: send it again as a new invite.
        if ((e as { status?: number }).status !== 404 && (e as { status?: number }).status !== 410) throw e;
        const ev = await gcal.insert(w.body); w.event_id = ev.id;
      }
      // A moved stream keeps its event: the saved invite moves to the stream's new key.
      await query('UPDATE calendar_invites SET stream_key = $7, event_id = $3, date = $4, attendees = $5, sig = $6, calendar_id = $8, updated_at = now() WHERE month_id = $1 AND stream_key = $2',
        [monthId, w.fromKey, w.event_id, w.date, w.attendees, w.sig, w.key, cal]);
      done.updated++;
    } catch (e) { errors.push(`${w.key}: ${(e as Error).message}`); }
  }
  for (const c of plan.cancel) {
    try {
      try { await gcal.remove(c.event_id, calOf.get(c.key) || 'primary'); }
      catch (e) { if (![404, 410].includes((e as { status?: number }).status || 0)) throw e; }
      await query('DELETE FROM calendar_invites WHERE month_id = $1 AND stream_key = $2', [monthId, c.key]);
      done.cancelled++;
    } catch (e) { errors.push(`${c.key}: ${(e as Error).message}`); }
  }
  // Force send: invites already sent and up to date, emailed to their hosts again (e.g. one that bounced).
  if (pick?.resend?.size) {
    const want = new Map((await wanted(monthId)).list.map(w => [w.key, w]));
    const have = new Map((await query('SELECT stream_key, event_id FROM calendar_invites WHERE month_id = $1', [monthId])).map(r => [r.stream_key as string, r.event_id as string]));
    for (const key of pick.resend) {
      const w = want.get(key);
      if (!w) continue;
      try {
        let id = have.get(key) || '';
        try {
          if (!id) throw Object.assign(new Error('not sent'), { status: 404 });
          const from = calOf.get(key) || 'primary';
          if (from !== cal) await gcal.move(id, from, cal);
          await gcal.patch(id, w.body, true, cal);
        } catch (e) {
          if (![404, 410].includes((e as { status?: number }).status || 0)) throw e;
          id = (await gcal.insert(w.body)).id;
        }
        await query(`INSERT INTO calendar_invites (month_id, stream_key, date, event_id, attendees, sig, calendar_id) VALUES ($1,$2,$3,$4,$5,$6,$7)
          ON CONFLICT (month_id, stream_key) DO UPDATE SET event_id = EXCLUDED.event_id, date = EXCLUDED.date, attendees = EXCLUDED.attendees, sig = EXCLUDED.sig, calendar_id = EXCLUDED.calendar_id, updated_at = now()`,
          [monthId, key, w.date, id, w.attendees, w.sig, cal]);
        done.resent++;
      } catch (e) { errors.push(`${key}: ${(e as Error).message}`); }
    }
  }
  return { ...done, errors };
}

/**
 * Right after a stream is unconfirmed (or a different version is published): cancel the invites of
 * streams that are no longer in the published schedule, so hosts hear at once. Nothing else is sent.
 * Returns null when calendar invites aren't set up.
 */
export async function cancelRemovedInvites(monthId: number) {
  if (!gcalConfigured()) return null;
  return sendInvites(monthId, undefined, true);
}

/** Invites whose events are on a different calendar from the current one (e.g. sent before switching to Livestream 2.0). */
export async function invitesElsewhere() {
  const r = await query('SELECT count(*)::int AS n FROM calendar_invites WHERE calendar_id <> $1', [calendarId()]);
  return Number(r[0]?.n || 0);
}

/**
 * Moves every invite on another calendar to the current one. Guests keep their invite and get no email.
 * Events already deleted in Google are marked as moved, so the next send simply recreates them if needed.
 */
export async function moveInvitesToCurrentCalendar() {
  const cal = calendarId();
  const rows = await query('SELECT month_id, stream_key, event_id, calendar_id FROM calendar_invites WHERE calendar_id <> $1 ORDER BY date', [cal]);
  let moved = 0, gone = 0;
  const errors: string[] = [];
  for (const r of rows) {
    try {
      try { await gcal.move(r.event_id, r.calendar_id || 'primary', cal); moved++; }
      catch (e) { if (![404, 410].includes((e as { status?: number }).status || 0)) throw e; gone++; }
      await query('UPDATE calendar_invites SET calendar_id = $3 WHERE month_id = $1 AND stream_key = $2', [r.month_id, r.stream_key, cal]);
    } catch (e) { errors.push(`${String(r.stream_key).split('|')[0]}: ${(e as Error).message}`); }
  }
  return { moved, gone, errors };
}

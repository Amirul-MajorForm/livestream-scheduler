import Link from 'next/link';
import { query } from '@/lib/db';
import { fmtDate, fmtRange } from '@/lib/format';
import { streamKey } from '@/lib/streamLog';
import { loadBrandColors } from '@/lib/brandPalette';
import { splitAdmins } from '@/lib/admins';
import { todaySG } from '@/lib/availabilityAccess';
import BrandPill from './BrandPill';
import PlatformTag from './PlatformTag';
import DevicePill from './DevicePill';
import { loadDeviceRules } from '@/lib/deviceRules';

const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00Z'); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };

/** Admin welcome: what's streaming today and over the next two days (published schedules). */
export default async function UpcomingStreams() {
  const today = todaySG(), last = addDays(today, 2);
  const nowMin = (() => { const t = new Date().toLocaleTimeString('en-GB', { timeZone: process.env.APP_TIMEZONE || 'Asia/Singapore', hour12: false }); const [h, m] = t.split(':').map(Number); return h * 60 + m; })();
  const [streams, admins, devs, dev] = await Promise.all([
    query(`SELECT s.*, m.id AS month_id FROM scheduled_streams s JOIN months m ON m.published_run_id = s.run_id
      WHERE s.date BETWEEN $1 AND $2 AND s.status <> 'cancelled' ORDER BY s.date, s.start_min, s.brand`, [today, last]),
    query(`SELECT a.month_id, a.stream_key, a.admin FROM stream_admins a`),
    query(`SELECT month_id, stream_key, phone, computer FROM stream_devices`),
    loadDeviceRules(),
  ]);
  const devOf = new Map(devs.map(d => [d.month_id + '#' + d.stream_key, d]));
  const inRooms = (list: string[] | undefined, room: string) => !!room && !!list?.some(r => r.toLowerCase() === room.toLowerCase());
  const adminOf = new Map(admins.map(a => [a.month_id + '#' + a.stream_key, a.admin as string]));
  const colors = await loadBrandColors(streams.map(s => s.brand));
  const days = [0, 1, 2].map(i => addDays(today, i));
  const of = (d: string) => streams.filter(s => String(s.date).slice(0, 10) === d);
  const todays = of(today);
  const liveNow = todays.filter(s => s.start_min <= nowMin && nowMin < s.end_min).length;
  const hours = (l: any[]) => Math.round(l.reduce((a, s) => a + s.end_min - s.start_min, 0) / 6) / 10;

  const list = (rows: any[], isToday: boolean) => rows.length === 0
    ? <p className="muted small" style={{ margin: '6px 0 0' }}>No streams scheduled.</p>
    : (
      <ul className="up-list">
        {rows.map(s => {
          const state = !isToday ? '' : s.end_min <= nowMin ? 'done' : s.start_min <= nowMin ? 'live' : '';
          const adm = splitAdmins(adminOf.get(s.month_id + '#' + streamKey(s)) || '');
          const d = devOf.get(s.month_id + '#' + streamKey(s));
          // Rooms set (on Planning rules) as needing no devices / no admin say nothing about them.
          const noDev = inRooms(dev.rules.noDeviceRooms, s.room || ''), noAdm = inRooms(dev.rules.noAdminRooms, s.room || '');
          const phones = (d?.phone || '').split(',').map((x: string) => x.trim()).filter(Boolean);
          return (
            <li key={s.id} className={state}>
              <Link href={`/admin/runs/${s.run_id}#s${s.id}`} className="up-row">
                <span className="up-time">{fmtRange(s.start_min, s.end_min)}{state === 'live' && <span className="live-dot">LIVE</span>}</span>
                <BrandPill brand={s.brand} color={colors[s.brand]} />
                <span className="up-host">{s.host_name || <em className="bad-text">No host</em>}</span>
                <PlatformTag platform={s.platform} />
                <span className="up-meta small muted">
                  {[s.room || 'Room TBC', s.period === 'MEGA' ? 'MEGA' + (s.sale ? ' ' + s.sale : '') : '', adm.length ? 'Admin: ' + adm.join(', ') : noAdm ? '' : 'No admin'].filter(Boolean).join(' · ')}
                  {!noDev && <span className="up-devices">
                    {phones.length ? phones.map((ph: string) => <DevicePill key={ph} name={ph} kind="phone" />) : <DevicePill name="" kind="phone" missing />}
                    {d?.computer ? <DevicePill name={d.computer} kind="laptop" /> : <DevicePill name="" kind="laptop" missing />}
                  </span>}
                </span>
                {s.status !== 'confirmed' && <span className="badge warn">Tentative</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    );

  return (
    <div className="upcoming" data-tour="upcoming">
      <div className="card up-today">
        <div className="up-head">
          <h2>Today <span className="muted">{fmtDate(today)}</span></h2>
          <span className="small muted">
            {todays.length} stream{todays.length === 1 ? '' : 's'} &middot; {hours(todays)} h
            {liveNow > 0 && <> &middot; <b className="live-text">{liveNow} live now</b></>}
          </span>
        </div>
        {list(todays, true)}
      </div>
      <div className="card up-next">
        <div className="up-head">
          <h2>Next 2 days</h2>
          <span className="small muted">{of(days[1]).length + of(days[2]).length} streams</span>
        </div>
        {days.slice(1).map(d => (
          <div key={d} className="up-day">
            <h3>{fmtDate(d)} <span className="small muted">{of(d).length} stream{of(d).length === 1 ? '' : 's'}</span></h3>
            {list(of(d), false)}
          </div>
        ))}
      </div>
    </div>
  );
}

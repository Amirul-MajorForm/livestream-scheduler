import { splitDevices } from '@/lib/autoAssign';
import AutoAssignButton from '@/components/AutoAssignButton';
import ClashCheck, { type ClashItem } from '@/components/ClashCheck';
import { findClashes } from '@/lib/clashes';
import { loadDeviceRules } from '@/lib/deviceRules';
import Link from 'next/link';
import { Fragment } from 'react';
import { notFound } from 'next/navigation';
import { query, one } from '@/lib/db';
import { monthLabel, monthRange } from '@/lib/data';
import { fmtDate, fmtDateTime, fmtRange, formatTime, SLOTS } from '@/lib/format';
import { START_MINS, type SummarySection } from '@/lib/scheduler';
import Flash from '@/components/Flash';
import ConfirmButton from '@/components/ConfirmButton';
import StatusSelect from '@/components/StatusSelect';
import { cancelledByLabel } from '@/lib/cancel';
import SortHeader, { readSort, sortRows } from '@/components/SortHeader';
import MonthCalendar, { type CalStream } from '@/components/MonthCalendar';
import FlagLegend, { FLAG_HELP, SHORT_TAG } from '@/components/FlagLegend';
import { findIssues } from '@/lib/issues';
import { getRules } from '@/lib/settings';
import { brandStats, brandHours, countedHours, platformCount } from '@/lib/brandStats';
import { publishRun, unpublishMonth, deleteRun, renameRun, duplicateRun, updateStream, deleteStream, addStream, setStreamStatus, setManyStatus, addStreamComment, setStreamAdmins, setStreamRoom, setStreamField, bulkEditStreams } from '../../actions';
import FilterForm from '@/components/FilterForm';
import BulkStreamBar from '@/components/BulkStreamBar';
import InvitesBar from '@/components/InvitesBar';
import PickCell from '@/components/PickCell';
import MultiFilter from '@/components/MultiFilter';
import { splitMulti } from '@/lib/multi';
import LiveDuration from '@/components/LiveDuration';
import { inviteStatus } from '@/lib/hostInvites';
import { gcalConfigured } from '@/lib/googleCalendar';
import NoCommitments from '@/components/NoCommitments';
import { SelectAllBox } from '@/components/BulkSelect';
import { ROOM_EDIT_FROM } from '@/lib/rooms';
import AdminPicker from '@/components/AdminPicker';
import ScrollKeeper from '@/components/ScrollKeeper';
import { ColumnWidths, ColGrip } from '@/components/ColumnWidths';
import { splitAdmins } from '@/lib/admins';
import { BRAND_PALETTE, tint } from '@/lib/colors';
import { loadBrandColors } from '@/lib/brandPalette';
import BrandPill from '@/components/BrandPill';
import { requireAdmin } from '@/lib/auth';
import { streamKey, canSetStatus } from '@/lib/streamLog';
import InsightsPanel from '@/components/InsightsPanel';
import CommentLink from '@/components/CommentLink';
import RoomDrag from '@/components/RoomDrag';
import HostPanel from '@/components/HostPanel';
import { todaySG } from '@/lib/availabilityAccess';
import { loadSuggestions } from '@/lib/insights';

type SP = { view?: string; host?: string; brand?: string; show?: string; pe?: string; pl?: string; rm?: string; st?: string; adm?: string; dv?: string; ic?: string; ins?: string; df?: string; dt?: string; dw?: string; ts?: string; te?: string; hr?: string; edit?: string; c?: string; sort?: string; dir?: string; ok?: string; bad?: string; t?: string };
const PLATFORMS = ['TikTok', 'Shopee', 'TikTok & Shopee'];
const VIEWS = [['list', 'List'], ['calendar', 'Calendar'], ['grid', 'Room calendar'], ['summary', 'Summary & diagnostics']] as const;

export default async function RunPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  const { id } = await params;
  const sp = await searchParams;
  const run = await one('SELECT * FROM schedule_runs WHERE id = $1', [Number(id)]);
  if (!run) notFound();
  const m = (await one('SELECT * FROM months WHERE id = $1', [run.month_id]))!;
  const { start, end, days } = monthRange(m.year, m.month);
  const [allStreams, hosts, rooms, brands, avail, sales, prefs] = await Promise.all([
    query('SELECT * FROM scheduled_streams WHERE run_id = $1 ORDER BY date, start_min, room', [run.id]),
    query('SELECT id, name, active, max_streams_month, platforms FROM hosts ORDER BY active DESC, name'),
    query('SELECT name FROM rooms ORDER BY sort_order, id'),
    query('SELECT name FROM brands ORDER BY sort_order, name'),
    query('SELECT host_id, date, hour FROM availability WHERE date BETWEEN $1 AND $2', [start, end]),
    query('SELECT name, day FROM sale_days WHERE month_id = $1', [m.id]),
    query('SELECT p.host_id, lower(b.name) AS brand, p.level FROM host_brand_prefs p JOIN brands b ON b.id = p.brand_id'),
  ]);
  const published = m.published_run_id === run.id;
  const invited = published ? await inviteStatus(m.id) : new Map<string, 'sent' | 'pending'>();

  // Cancelled streams stay in the list (struck through, with the reason) but count for nothing:
  // no hours, no warnings, no commitments, no calendar or room grid.
  const streams = allStreams.filter(x => x.status !== 'cancelled');
  // Comments and change history for this month's streams (kept with the stream across versions).
  const user = await requireAdmin();
  const [canStatus, commentRows, historyRows, people, adminRows, adminNames, deviceList, deviceRows] = await Promise.all([
    canSetStatus(user.email),
    query('SELECT stream_key, body, author, created_at FROM stream_comments WHERE month_id = $1 ORDER BY created_at', [m.id]),
    query('SELECT stream_key, action, detail, author, created_at FROM stream_history WHERE month_id = $1 ORDER BY created_at DESC', [m.id]),
    query('SELECT lower(email) AS email, name FROM users'),
    query('SELECT stream_key, admin FROM stream_admins WHERE month_id = $1', [m.id]),
    // The Admin dropdown offers admin logins (first name) and anyone already used as an admin.
    query(`SELECT DISTINCT admin AS name FROM stream_admins UNION SELECT DISTINCT split_part(trim(name), ' ', 1) FROM users WHERE role = 'admin' AND trim(name) <> ''`),
    query('SELECT name, kind FROM devices ORDER BY kind, sort_order, name'),
    query('SELECT stream_key, phone, computer FROM stream_devices WHERE month_id = $1', [m.id]),
  ]);
  const devicesOf = new Map(deviceRows.map(d => [d.stream_key as string, { phone: d.phone as string, computer: d.computer as string }]));
  const devFor = (x: any) => devicesOf.get(streamKey(x)) || { phone: '', computer: '' };
  const deviceOptions = (kind: 'phone' | 'computer', cur: string) =>
    [...new Set([...deviceList.filter(d => d.kind === kind).map(d => String(d.name)), ...splitDevices(cur)])].map(d => ({ value: d, label: d }));
  const allDevices = [...new Set([...deviceList.map(d => String(d.name)), ...deviceRows.flatMap(d => [d.phone, d.computer]).flatMap(splitDevices)])].sort((a, b) => a.localeCompare(b));
  const brandEdge = await loadBrandColors(streams.map(x => x.brand as string));
  const calColors = Object.fromEntries(Object.entries(brandEdge).map(([b, e]) => [b, tint(e)]));
  const adminOf = new Map(adminRows.map(a => [a.stream_key as string, a.admin as string]));
  const team = [...new Set(adminNames.flatMap(a => splitAdmins(a.name)))].sort((a, b) => a.localeCompare(b));
  // Colours: rooms by their order in Rooms, admins by name order (rooms start further along the palette so the two read apart).
  // Rooms only seen in imported data (e.g. the sheet's Location) come after the Rooms list, alphabetically.
  const roomNames = [...new Set([...rooms.map(r => String(r.name).toLowerCase()),
    ...streams.map(x => String(x.room).toLowerCase()).filter(Boolean).sort()])];
  const roomColor = new Map(roomNames.map((r, i) => [r, BRAND_PALETTE[(i + 5) % BRAND_PALETTE.length].edge]));
  // Options for the searchable dropdowns in the list (sorted A–Z in the picker).
  const hostOptions = (x: any) => hosts.filter(h => h.active || h.id === x.host_id).map(h => ({ value: String(h.id), label: String(h.name) }));
  const brandOptions = (cur: string) => [...new Set([...brands.map(b => String(b.name)), cur])].filter(Boolean).map(b => ({ value: b, label: b, color: brandEdge[b] }));
  const roomOptions = (cur: string | null) => [...new Set([...rooms.map(r => String(r.name)), ...(cur ? [cur] : [])])]
    .map(r => ({ value: r, label: r, color: roomColor.get(r.toLowerCase()) }));
  const adminColor = new Map(team.map((n, i) => [n.toLowerCase(), BRAND_PALETTE[i % BRAND_PALETTE.length].edge]));
  const adminFor = (x: any) => adminOf.get(streamKey(x)) || '';
  const adminsFor = (x: any) => splitAdmins(adminFor(x));
  const nameOf = new Map(people.map(p => [p.email as string, (p.name as string) || (p.email as string)]));
  const who = (email: string) => nameOf.get((email || '').toLowerCase()) || email || 'someone';
  const commentsBy = new Map<string, typeof commentRows>();
  commentRows.forEach(c => commentsBy.set(c.stream_key, [...(commentsBy.get(c.stream_key) || []), c]));
  const historyBy = new Map<string, typeof historyRows>();
  historyRows.forEach(h => historyBy.set(h.stream_key, [...(historyBy.get(h.stream_key) || []), h]));
  const origin = (s: { fixed: boolean; edited: boolean }) =>
    (run.stats as { imported?: boolean } | null)?.imported ? 'Imported from the sheet' : s.fixed ? 'Pre-planned stream' : 'Placed by the scheduler';
  const historyTip = (s: any) => {
    const h = historyBy.get(streamKey(s)) || [];
    const lines = h.slice(0, 12).map(x => `${fmtDateTime(x.created_at)} \u00b7 ${who(x.author)}\n  ${x.action}: ${x.detail}`);
    return ['Change history', ...(lines.length ? lines : ['No changes recorded yet.']), (h.length > 12 ? `\u2026 and ${h.length - 12} earlier` : ''),
      `Origin: ${origin(s)} (${fmtDateTime(run.created_at)})`].filter(Boolean).join('\n');
  };
  // The comment thread for one stream: under its row in the list, or as a pop-up in the calendar views.
  const commentCount = (x: any) => (commentsBy.get(streamKey(x)) || []).length;
  // Each person keeps the same colour on every comment.
  // Logins in a fixed order get the palette in turn, so different people get different colours.
  const authorOrder = new Map([...people.map(p => String(p.email))].sort().map((e, i) => [e, i]));
  const authorColor = (email: string) => {
    const e = (email || '').toLowerCase();
    let i = authorOrder.get(e);
    if (i === undefined) { i = 0; for (const ch of e) i = (i * 31 + ch.charCodeAt(0)) >>> 0; }
    return BRAND_PALETTE[i % BRAND_PALETTE.length].edge;
  };
  const commentPanel = (s: any, closeHref: string) => (
    <div className="comment-panel">
      <strong>Comments on {s.brand}, {fmtDate(s.date)} {fmtRange(s.start_min, s.end_min)}</strong>
      <ul>
        {(commentsBy.get(streamKey(s)) || []).map((c, i) => (
          <li key={i} className="cmt-by" style={{ '--who': authorColor(c.author) } as React.CSSProperties}>
            <span className="small"><b className="cmt-who">{who(c.author)}</b> <span className="muted">&middot; {fmtDateTime(c.created_at)}</span></span><div>{c.body}</div>
          </li>
        ))}
        {!(commentsBy.get(streamKey(s)) || []).length && <li className="muted small">No comments yet.</li>}
      </ul>
      <form action={addStreamComment} className="comment-form" key={sp.t || ''}>
        <input type="hidden" name="id" value={s.id} /><input type="hidden" name="runId" value={run.id} />
        <input type="hidden" name="returnTo" value={qs({ c: String(s.id) })} />
        <textarea name="body" rows={2} placeholder="Write a comment (e.g. brand asked to move this to 8PM)" required maxLength={2000} />
        <div className="row-actions"><button type="submit" className="primary">Add comment</button><Link href={closeHref} scroll={false}>Close</Link></div>
      </form>
      <p className="small muted" style={{ margin: 0 }}>Comments stay with this stream across versions of the schedule.</p>
    </div>
  );
  const view = VIEWS.some(v => v[0] === sp.view) ? sp.view! : 'list';
  // Host and brand filters can hold several picks ("3|7", "Dettol|MOOM").
  const hostIds = splitMulti(sp.host).map(Number).filter(Boolean);
  const brandSel = splitMulti(sp.brand).map(b => b.toLowerCase());
  const hostFilter = hostIds.length ? hostIds : null;
  const show = ['flagged', 'nohost', 'edited'].includes(sp.show || '') ? sp.show! : '';
  // Older links used show=confirmed / show=tentative; they now go to the Status filter.
  const st = ['confirmed', 'tentative', 'cancelled'].includes(sp.st || '') ? sp.st! : ['confirmed', 'tentative'].includes(sp.show || '') ? sp.show! : '';
  const pe = ['BAU', 'MEGA'].includes(sp.pe || '') ? sp.pe! : '';
  const pl = PLATFORMS.includes(sp.pl || '') ? sp.pl! : '';
  const rmSel = splitMulti(sp.rm).map(r => r.toLowerCase()), rm = rmSel.length ? 'y' : '';
  const adm = sp.adm || '', dv = sp.dv || '';
  // Date range (either end optional), kept inside this month.
  const isoOk = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) ? v : '');
  const df = isoOk(sp.df), dt = isoOk(sp.dt);
  // Start / end time ("20:00") and length in hours ("2", "1.5"), several picks each.
  const DAYS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];
  const dwSel = splitMulti(sp.dw).filter(d => DAYS.includes(d));
  const dayOf = (x: Record<string, any>) => DAYS[(new Date(String(x.date).slice(0, 10) + 'T00:00:00Z').getUTCDay() + 6) % 7];
  const tsSel = splitMulti(sp.ts), teSel = splitMulti(sp.te), hrSel = splitMulti(sp.hr);
  const startOf = (s: any) => formatTime(s.start_min % 1440), endOf = (s: any) => formatTime(s.end_min % 1440);
  // Hours count each platform: a 2-hour stream on TikTok & Shopee is 4 hours toward commitments.
  const hoursOf = (s: any) => String(Math.round(countedHours(s) * 10) / 10);
  const { sort, dir } = readSort(sp, ['date', 'start', 'end', 'hours', 'host', 'brand', 'platform', 'room', 'period', 'phone', 'computer', 'admin', 'status'], 'date');

  // Warnings with explanations (re-checked on every page load, so they reflect manual edits).
  const prefsByHost = new Map<number, Record<string, string>>();
  prefs.forEach(p => prefsByHost.set(p.host_id, { ...(prefsByHost.get(p.host_id) || {}), [p.brand]: p.level }));
  const issues = findIssues(streams as any, avail as any, hosts.map(h => ({ ...h, prefs: prefsByHost.get(h.id) || {} })) as any, await getRules());
  // A version imported from the sheet is a record of what happened: there was no availability
  // entered and the sheet has no studio rooms, so those two checks would only be noise.
  const imported = !!(run.stats as { imported?: boolean } | null)?.imported;
  if (imported) {
    for (const [id, list] of issues) {
      const kept = list.filter(x => x.tag !== 'Host not marked available' && x.tag !== 'No room');
      if (kept.length) issues.set(id, kept); else issues.delete(id);
    }
  }
  const conflicts = issues;
  const insights = await loadSuggestions(run.id);
  const suggestionFor = new Map(insights.suggestions.map(x => [x.streamId, x]));
  const minConf = sp.ic === 'high' || sp.ic === 'low' ? sp.ic : 'medium';

  // Hours (sessions are 2-hour slots; scheduled hours are each stream's length x its platforms).
  const hrs = (n: number) => (Math.round(n * 10) / 10).toLocaleString('en-SG');
  const scheduledHours = streams.reduce((a, x) => a + countedHours(x), 0);
  const shownHours = (list: any[]) => list.reduce((a, x) => a + countedHours(x), 0);

  let shown = allStreams;
  if (hostFilter) shown = shown.filter(s => hostIds.includes(s.host_id));
  if (brandSel.length) shown = shown.filter(s => brandSel.includes(s.brand.toLowerCase()));
  if (show === 'flagged') shown = shown.filter(s => conflicts.has(s.id));
  if (show === 'nohost') shown = shown.filter(s => !s.host_name);
  if (show === 'edited') shown = shown.filter(s => s.edited);
  if (st) shown = shown.filter(s => s.status === st);
  if (pe) shown = shown.filter(s => s.period === pe);
  if (pl) shown = shown.filter(s => s.platform === pl);
  if (rmSel.length) shown = shown.filter(s => s.room ? rmSel.includes(String(s.room).toLowerCase()) : rmSel.includes('-'));
  if (df) shown = shown.filter(s => String(s.date).slice(0, 10) >= df);
  if (dt) shown = shown.filter(s => String(s.date).slice(0, 10) <= dt);
  if (dwSel.length) shown = shown.filter(s => dwSel.includes(dayOf(s)));
  if (tsSel.length) shown = shown.filter(s => tsSel.includes(startOf(s)));
  if (teSel.length) shown = shown.filter(s => teSel.includes(endOf(s)));
  if (hrSel.length) shown = shown.filter(s => hrSel.includes(hoursOf(s)));
  const devRules = (await loadDeviceRules()).rules;
  const noAdminRoom = (x: any) => !!x.room && !!devRules.noAdminRooms?.some(r => r.toLowerCase() === String(x.room).toLowerCase());
  if (adm) shown = shown.filter(s => adm === '-' ? !adminFor(s) && !noAdminRoom(s) : adminsFor(s).some(a => a.toLowerCase() === adm.toLowerCase()));
  if (dv) shown = shown.filter(s => { const d = devFor(s); return dv === '-' ? !d.phone || !d.computer : [d.phone, d.computer].flatMap(splitDevices).some(x => x.toLowerCase() === dv.toLowerCase()); });
  const filtered = !!(hostFilter || show || sp.brand || st || pe || pl || rm || adm || dv || df || dt || dwSel.length || tsSel.length || teSel.length || hrSel.length);
  // Same phone or computer on two streams at overlapping times on the same day.
  const deviceClash = new Map<number, { kind: 'phone' | 'computer'; name: string; others: string[] }[]>();
  {
    const live = streams.filter(x => x.status !== 'cancelled');
    for (const kind of ['phone', 'computer'] as const) {
      for (const a of live) {
        for (const name of splitDevices(devFor(a)[kind])) {
          const others = live.filter(b => b.id !== a.id && String(b.date).slice(0, 10) === String(a.date).slice(0, 10)
            && splitDevices(devFor(b)[kind]).some(x => x.toLowerCase() === name.toLowerCase()) && b.start_min < a.end_min && a.start_min < b.end_min);
          if (others.length) deviceClash.set(a.id, [...(deviceClash.get(a.id) || []), { kind, name, others: others.map(b => `${b.brand} ${fmtRange(b.start_min, b.end_min)}`) }]);
        }
      }
    }
  }
  // "Check clashes": every room, phone, laptop, admin or host on two streams at overlapping times.
  const clashItems: ClashItem[] = findClashes(streams.map(x => ({ id: x.id, date: String(x.date).slice(0, 10), start_min: x.start_min, end_min: x.end_min,
    brand: x.brand, status: x.status, host: x.host_name || '', room: x.room || '', phones: splitDevices(devFor(x).phone), computer: devFor(x).computer || '' })))
    .map(c => ({ kind: c.kind, name: c.name, when: fmtDate(c.date),
      a: { id: c.a.id, label: `${c.a.brand} ${fmtRange(c.a.start_min, c.a.end_min)}` }, b: { id: c.b.id, label: `${c.b.brand} ${fmtRange(c.b.start_min, c.b.end_min)}` } }));
  const sortKey: Record<string, (s: any) => string | number> = {
    date: s => s.date + String(s.start_min).padStart(4, '0'),
    start: s => s.start_min % 1440, end: s => s.end_min % 1440 || 1440, hours: s => s.end_min - s.start_min,
    host: s => s.host_name, brand: s => s.brand, platform: s => s.platform, room: s => s.room, period: s => s.period,
    admin: s => adminFor(s), status: s => s.status, phone: s => devFor(s).phone, computer: s => devFor(s).computer,
  };
  shown = sortRows(shown, sortKey[sort], dir);

  const base = `/admin/runs/${run.id}`;
  const qs = (over: Record<string, string | undefined>) => {
    const q = new URLSearchParams();
    const merged = { view, host: sp.host, brand: sp.brand, show: show || undefined, st: st || undefined, pe: sp.pe, pl: sp.pl, rm: sp.rm, adm: sp.adm, dv: sp.dv, df: df || undefined, dt: dt || undefined, dw: sp.dw, ts: sp.ts, te: sp.te, hr: sp.hr, sort: sp.sort, dir: sp.dir, ...over };
    Object.entries(merged).forEach(([k, v]) => { if (v && !(k === 'view' && v === 'list')) q.set(k, v); });
    const s = q.toString();
    return s ? base + '?' + s : base;
  };
  // Live per-brand and overall hours (recounted from the streams, so edits are reflected).
  // Versions imported from the sheet were not made by the scheduler, so they carry no commitments
  // summary: count them against the month's Commitments tab as it is now. Imported Mega streams
  // have no sale name either, so take it from the sale day on that date.
  let statSections = run.sections as SummarySection[];
  if (!statSections.some(x => x.title.toLowerCase().startsWith('brand / campaign'))) {
    const cm = await query(`SELECT c.period, c.sale, c.platform, c.qty, b.name AS brand FROM commitments c JOIN brands b ON b.id = c.brand_id
      WHERE c.month_id = $1 ORDER BY c.sort_order, c.id`, [m.id]);
    statSections = [...statSections, { title: 'Brand / campaign commitments', headers: [], rows: cm.map(c => [c.brand, String(c.period).toUpperCase(), c.sale, c.platform, c.qty]) }];
  }
  const saleOnDay = new Map(sales.map(x => [Number(x.day), String(x.name)]));
  const statStreams = streams.map(x => x.sale ? x : { ...x, sale: saleOnDay.get(Number(String(x.date).slice(8, 10))) || '' });
  const brands_ = brandStats(statSections, statStreams as any);
  // Hours scheduled with a host (length x platforms) against hours committed, per brand and period.
  const bh = new Map(brands_.map(b => [b.brand, brandHours(b)]));
  const tot = [...bh.values()].reduce((a, h) => ({
    bauC: a.bauC + h.bau.committed, bauF: a.bauF + h.bau.counted, megaC: a.megaC + h.mega.committed, megaF: a.megaF + h.mega.counted,
  }), { bauC: 0, bauF: 0, megaC: 0, megaF: 0 });
  const totC = tot.bauC + tot.megaC, totF = tot.bauF + tot.megaF, totShort = totC - totF;
  const totSessions = brands_.reduce((n, b) => n + b.committed, 0);
  brands_.sort((a, b) => bh.get(b.brand)!.short - bh.get(a.brand)!.short || bh.get(b.brand)!.committed - bh.get(a.brand)!.committed || a.brand.localeCompare(b.brand));
  const pctOf = (f: number, c: number) => c ? Math.round((f / c) * 100) : 100;
  const saleName = new Map(sales.map(x => [String(x.name).toLowerCase(), String(x.name)]));
  const confirmedCount = streams.filter(x => x.status === 'confirmed').length;
  const confirmedHours = shownHours(streams.filter(x => x.status === 'confirmed'));
  const listView = view === 'summary' || view === 'grid' ? 'list' : view;
  const sortParams = { view: view === 'list' ? undefined : view, host: sp.host, brand: sp.brand, show: show || undefined, st: st || undefined, pe: sp.pe, pl: sp.pl, rm: sp.rm, adm: sp.adm, dv: sp.dv, df: df || undefined, dt: dt || undefined, dw: sp.dw, ts: sp.ts, te: sp.te, hr: sp.hr };
  const NO_FILTERS = { host: undefined, show: undefined, brand: undefined, st: undefined, pe: undefined, pl: undefined, rm: undefined, adm: undefined, df: undefined, dt: undefined, dw: undefined, ts: undefined, te: undefined, hr: undefined };
  const noHost = streams.filter(s => !s.host_name).length;

  return (
    <>
      <div className="page-head">
        <div>
          <div className="small muted">
            <Link href="/admin/months">Months</Link> / <Link href={`/admin/months/${m.id}?tab=schedule`}>{monthLabel(m.year, m.month)}</Link> /
          </div>
          <h1>{run.label || 'Version #' + run.id} {published && <span className="badge accent">Published</span>}</h1>
          <p className="muted small">Generated {fmtDateTime(run.created_at)}</p>
        </div>
        <div className="row-actions">
          {published ? (
            <form action={unpublishMonth} data-tour="run-publish">
              <input type="hidden" name="monthId" value={m.id} /><input type="hidden" name="returnTo" value={base} />
              <ConfirmButton message="Hide this schedule from hosts?">Unpublish</ConfirmButton>
            </form>
          ) : (
            <form action={publishRun} data-tour="run-publish">
              <input type="hidden" name="runId" value={run.id} />
              <ConfirmButton className="primary" message={m.published_run_id ? 'Replace the currently published version with this one?' : 'Publish this schedule to hosts?'}>
                Publish to hosts
              </ConfirmButton>
            </form>
          )}
          <ClashCheck clashes={clashItems} />
          <AutoAssignButton runId={run.id} confirmed={confirmedCount} tentative={streams.filter(x => x.status !== 'confirmed' && x.status !== 'cancelled').length} />
          <Link className="btn" href={`${base}/client${sp.brand ? "?brand=" + encodeURIComponent(sp.brand) : ""}`} title="A clean picture of the schedule to send to a client (PNG)">Client view (image)</Link>
          {filtered
            ? <a className="btn" href={`${base}/export?ids=${shown.map(x => x.id).join(',')}`} title="Exports only the streams shown by your filters, in the order shown">Export CSV ({shown.length} shown)</a>
            : <a className="btn" href={`${base}/export${sp.sort ? `?ids=${shown.map(x => x.id).join(',')}` : ''}`}>Export CSV</a>}
          <form action={duplicateRun}><input type="hidden" name="runId" value={run.id} /><button type="submit">Duplicate</button></form>
          {!published && (
            <form action={deleteRun}>
              <input type="hidden" name="runId" value={run.id} />
              <ConfirmButton className="danger" message="Delete this version? This can't be undone.">Delete</ConfirmButton>
            </form>
          )}
        </div>
      </div>
      <Flash sp={sp} toast />
      <ScrollKeeper id={'run-' + run.id} inner=".run-scroll" />
      {published
        ? <><div className="notice info slim">This version is live: hosts see it, including any streams you confirm here. Use Duplicate to work on a draft copy.{imported ? ' Imported from the sheet, so the availability and room checks are switched off.' : ''}</div>
            <InvitesBar monthId={m.id} returnTo={qs({})} /></>
        : <div className="notice warn slim">
            <strong>Draft: hosts can&rsquo;t see this version.</strong> Confirming streams here won&rsquo;t show on host pages until you click <em>Publish to hosts</em>.
            {m.published_run_id && <> The version hosts see now is <Link href={`/admin/runs/${m.published_run_id}`}>this one</Link>.</>}
          </div>}

      {totSessions === 0 && <NoCommitments monthId={m.id} returnTo={qs({})} />}
      <div className="kpis" data-tour="run-stats">
        <div className="kpi" data-tip={'Committed hours:\nAll sessions on the Commitments tab for this month, at 2 hours per platform (a TikTok & Shopee session is 4 hours).'}>
          <div className="lab">Committed</div>
          <div className="v">{hrs(totC)} h</div>
          <div className="s">BAU {hrs(tot.bauC)} &middot; Mega {hrs(tot.megaC)} &middot; {totSessions} sessions</div>
        </div>
        <div className="kpi" data-tip={'Fulfilled hours:\nHours scheduled with a host (stream length \u00d7 platforms, so 2 h on TikTok & Shopee = 4 h), up to each brand\u2019s committed BAU and Mega hours. Updates when you edit streams.'}>
          <div className="lab">Fulfilled</div>
          <div className="v ok">{hrs(totF)} h {totC > 0 && <small>{pctOf(totF, totC)}%</small>}</div>
          <div className="s">BAU {hrs(tot.bauF)}/{hrs(tot.bauC)} &middot; Mega {hrs(tot.megaF)}/{hrs(tot.megaC)}</div>
        </div>
        <Link className="kpi" href={`${base}?view=summary`} data-tip={'Not fulfilled:\nCommitted hours with no stream yet. Click for the scheduler\u2019s reason for each one.'}>
          <div className="lab">Not fulfilled</div>
          <div className={'v' + (totShort ? ' bad' : '')}>{hrs(totShort)} h</div>
          <div className="s">BAU {hrs(tot.bauC - tot.bauF)} &middot; Mega {hrs(tot.megaC - tot.megaF)} &middot; see why</div>
        </Link>
        <Link className="kpi" href={qs({ ...NO_FILTERS, st: 'confirmed', view: listView })} data-tip={'Scheduled and confirmed:\nAll streams in this version (actual lengths), and how many you have confirmed. Click to list the confirmed ones.'}>
          <div className="lab">Scheduled</div>
          <div className="v">{hrs(scheduledHours)} h</div>
          <div className="s">{streams.length} streams &middot; <span className="okt">{confirmedCount} confirmed ({hrs(confirmedHours)} h)</span></div>
        </Link>
        <Link className="kpi" href={qs({ show: 'nohost', view: listView })} data-tip={'Streams without a host:\n' + FLAG_HELP['No host'] + '\nClick to list them, then hover the red tag for the reason.'}>
          <div className="lab">No host</div>
          <div className={'v' + (noHost ? ' bad' : '')}>{noHost}</div>
          <div className="s">{hrs(shownHours(streams.filter(x => !x.host_name)))} h</div>
        </Link>
        <Link className="kpi" href={qs({ show: 'flagged', view: listView })} data-tip={'Streams with warnings:\nStreams with an amber or red tag. Hover any tag to see exactly what is wrong. Warnings never block publishing.'}>
          <div className="lab">Warnings</div>
          <div className={'v' + (conflicts.size ? ' warn' : '')}>{conflicts.size}</div>
          <div className="s">click to list</div>
        </Link>
      </div>

      <InsightsPanel runId={run.id} suggestions={insights.suggestions} applied={insights.applied} history={insights.history}
        returnTo={qs({ ins: '1', ic: sp.ic })} minConf={minConf} open={sp.ins === '1'} pastCount={insights.pastCount}
        pastFrom={insights.pastFrom} pastTo={insights.pastTo}
        tentative={streams.filter(x => x.status === 'tentative' && !x.fixed && String(x.date).slice(0, 10) >= todaySG()).length} />

      <details className="brand-section" open data-tour="brand-tiles">
        <summary>
          <strong>By brand</strong>{' '}
          <span className="small muted">
            {brands_.filter(b => bh.get(b.brand)!.short > 0).length} of {brands_.filter(b => b.committed).length} short &middot; hover for detail, click to filter
          </span>
        </summary>
        <div className="brand-grid">
          {brands_.map(b => {
            const h = bh.get(b.brand)!;
            const short = h.short;
            // Brands with no commitment: break their streams down by period and platform instead.
            const own = b.committed ? [] : statStreams.filter((x: any) => String(x.brand).toLowerCase() === b.brand.toLowerCase());
            const lenH = (x: any) => countedHours(x);
            const extraBy = new Map<string, { n: number; h: number }>();
            for (const x of own as any[]) {
              const k = (x.period === 'MEGA' ? 'Mega' : 'BAU') + ' ' + x.platform + (x.period === 'MEGA' && x.sale ? ' (' + x.sale + ')' : '');
              const e = extraBy.get(k) ?? { n: 0, h: 0 }; e.n++; e.h += lenH(x); extraBy.set(k, e);
            }
            const tip = b.brand + ':\n' + (b.committed ? '' : 'No commitment this month, so every stream is extra.\n') +
              (['bau', 'mega'] as const).filter(k => h[k].committed || h[k].scheduled).map(k =>
                b.committed ? `${k === 'mega' ? 'Mega' : 'BAU'}: ${hrs(h[k].scheduled)} h scheduled of ${hrs(h[k].committed)} h committed` : `${k === 'mega' ? 'Mega' : 'BAU'}: ${hrs(h[k].scheduled)} h scheduled`).join('\n') +
              (extraBy.size ? '\n\nBy period and platform:\n' + [...extraBy.entries()].sort().map(([k, e]) => `${k}: ${e.n} stream${e.n === 1 ? '' : 's'}, ${hrs(e.h)} h`).join('\n') : '') +
              (b.lines.length ? '\n\nBy sale and platform (2 h per platform per stream):\n' + b.lines.map(l =>
                `${l.period === 'mega' ? 'Mega' : 'BAU'} ${l.platform}${l.period === 'mega' ? ' (' + l.sale.split(',').map(x => saleName.get(x.trim()) || x.trim()).join(', ') + ')' : ''}: ${l.fulfilled * l.hoursEach}/${l.committed * l.hoursEach} h`).join('\n') : '') +
              (b.extraStreams && b.committed ? `\n${b.extraStreams} stream${b.extraStreams === 1 ? '' : 's'} (${hrs(b.extraHours)} h) don\u2019t match a line above (other platform, or Mega on a day that isn\u2019t a sale day).` : '');
            const active = brandSel.length === 1 && brandSel[0] === b.brand.toLowerCase();
            const part = (k: 'bau' | 'mega') => (h[k].committed > 0 || h[k].scheduled > 0) && (
              <span key={k}>{k === 'bau' ? 'BAU' : 'Mega'} {hrs(h[k].scheduled)}/{hrs(h[k].committed)}
                {h[k].short > 0 && <em> &minus;{hrs(h[k].short)}</em>}</span>
            );
            return (
              <Link key={b.brand} href={active ? qs({ brand: undefined }) : qs({ brand: b.brand, view: listView })}
                className={'brand-tile' + (active ? ' on' : '') + (short ? ' short' : b.committed ? ' done' : '')} data-tip={tip}>
                <div className="bt-head">
                  <strong>{b.brand}</strong>
                  {b.committed > 0
                    ? <span className={short ? 'bt-short' : 'bt-done'}>{hrs(h.scheduled)}/{hrs(h.committed)} h</span>
                    : <span className="bt-extra"><small>extra</small> {hrs(h.scheduled)} h</span>}
                </div>
                {b.committed > 0 ? <div className="bar"><span style={{ width: Math.min(100, pctOf(h.scheduled, h.committed)) + '%' }} /></div> : <div className="bar extra" />}
                <div className="bt-line">
                  {b.committed > 0 ? <>{part('bau')}{part('mega')}</> : <>
                    {(['bau', 'mega'] as const).filter(k => h[k].scheduled > 0).map(k => <span key={k}>{k === 'bau' ? 'BAU' : 'Mega'} {hrs(h[k].scheduled)} h</span>)}
                  </>}
                </div>
              </Link>
            );
          })}
        </div>
      </details>

      <div className="tabs" data-tour="run-views">
        {VIEWS.map(([k, label]) => <Link key={k} href={qs({ view: k, edit: undefined })} className={view === k ? 'on' : ''}>{label}</Link>)}
      </div>

      {(view === 'list' || view === 'calendar') && (
        <div className="toolbar-row">
        <FilterForm key={qs({})} className="inline toolbar">
          {view !== 'list' && <input type="hidden" name="view" value={view} />}
          {sp.sort && <input type="hidden" name="sort" value={sp.sort} />}
          {sp.dir && <input type="hidden" name="dir" value={sp.dir} />}
          <MultiFilter name="host" label="Filter by host" allLabel="All hosts" noun="hosts" value={hostIds.map(String)}
            options={hosts.map(h => ({ value: String(h.id), label: String(h.name) }))} />
          <MultiFilter name="brand" label="Filter by brand" allLabel="All brands" noun="brands"
            value={splitMulti(sp.brand).map(b => String(brands.find(x => String(x.name).toLowerCase() === b.toLowerCase())?.name ?? b))}
            options={brands.map(b => ({ value: String(b.name), label: String(b.name) }))} />
          <select name="show" defaultValue={show} aria-label="Show">
            <option value="">All streams</option>
            <option value="flagged">Only streams with warnings</option>
            <option value="nohost">Only streams without a host</option>
            <option value="edited">Only edited streams</option>
          </select>
          <select name="pe" defaultValue={pe} aria-label="Filter by period">
            <option value="">All periods</option><option value="BAU">BAU</option><option value="MEGA">MEGA</option>
          </select>
          <select name="pl" defaultValue={pl} aria-label="Filter by platform">
            <option value="">All platforms</option>
            {PLATFORMS.map(p => <option key={p} value={p}>{p}</option>)}
          </select>
          <MultiFilter name="rm" label="Filter by room" allLabel="All rooms" noun="rooms" value={splitMulti(sp.rm)}
            options={[...[...new Set([...rooms.map(r => String(r.name)), ...streams.map(x => String(x.room)).filter(Boolean)])].map(r => ({ value: r, label: r })), { value: '-', label: 'No room' }]} />
          <select name="st" defaultValue={st} aria-label="Filter by status">
            <option value="">All statuses</option><option value="tentative">Tentative</option><option value="confirmed">Confirmed</option><option value="cancelled">Cancelled</option>
          </select>
          <select name="adm" defaultValue={adm} aria-label="Filter by admin">
            <option value="">All admins</option>
            {team.map(n => <option key={n} value={n}>{n}</option>)}
            <option value="-">No admin</option>
          </select>
          <select name="dv" defaultValue={dv} aria-label="Filter by device">
            <option value="">All devices</option>
            {allDevices.map(n => <option key={n} value={n}>{n}</option>)}
            <option value="-">Missing a device</option>
          </select>
          <label className="inline small date-range">From
            <input type="date" name="df" defaultValue={df} min={start} max={dt || end} aria-label="From date" />
            to
            <input type="date" name="dt" defaultValue={dt} min={df || start} max={end} aria-label="To date" />
          </label>
          {(() => {
            const uniq = (f: (s: any) => string, num = false) => [...new Set(allStreams.map(f))].sort((a, b) => num ? Number(a) - Number(b) : a.localeCompare(b));
            return (
              <>
                <MultiFilter name="dw" label="Filter by day" allLabel="Any day" noun="days" keepOrder value={dwSel} options={DAYS.map(d => ({ value: d, label: d }))} />
                <MultiFilter name="ts" label="Filter by start time" allLabel="Any start" noun="starts" value={tsSel} options={uniq(startOf).map(v => ({ value: v, label: v }))} />
                <MultiFilter name="te" label="Filter by end time" allLabel="Any end" noun="ends" value={teSel} options={uniq(endOf).map(v => ({ value: v, label: v }))} />
                <MultiFilter name="hr" label="Filter by hours" allLabel="Any length" noun="lengths" value={hrSel} options={uniq(hoursOf, true).map(v => ({ value: v, label: v + ' h' }))} />
              </>
            );
          })()}
          {filtered && <Link href={qs(NO_FILTERS)} scroll={false}>Clear filters</Link>}
          <span className="muted small">{shown.length} of {allStreams.length} streams{allStreams.length > streams.length ? ` (${allStreams.length - streams.length} cancelled)` : ''}</span>
        </FilterForm>
        {(() => {
          // Totals for what the filters show (cancelled streams don't count).
          const live = shown.filter(x => x.status !== 'cancelled');
          const h = (list: any[]) => hrs(shownHours(list));
          const plat = (x: any) => { const p = String(x.platform).toLowerCase(); return p.includes('tiktok') && p.includes('shopee') ? 'both' : p.includes('shopee') ? 'sp' : 'tt'; };
          const tt = live.filter(x => plat(x) === 'tt'), spo = live.filter(x => plat(x) === 'sp'), both = live.filter(x => plat(x) === 'both');
          const byBrand = [...live.reduce<Map<string, any[]>>((m, x) => m.set(String(x.brand), [...(m.get(String(x.brand)) || []), x]), new Map())]
            .sort((a, b) => shownHours(b[1]) - shownHours(a[1]) || a[0].localeCompare(b[0]));
          const cancelled = shown.length - live.length;
          return (
            <div className="sched-totals" aria-label="Totals for the streams shown">
              <span className="st-main"><strong>{live.length}</strong> stream{live.length === 1 ? '' : 's'} &middot; <strong>{h(live)} h</strong>
                <span className="muted small">{filtered ? ' shown' : ' in this version'}{cancelled ? ` (${cancelled} cancelled not counted)` : ''}</span></span>
              <span className="st-group" data-tip={'By platform:\nTikTok only, Shopee only, and streams run on both at once. "On TikTok" / "On Shopee" include the both-platform streams.'}>
                <span className="st-chip"><b>TT</b> {tt.length} &middot; {h(tt)} h</span>
                <span className="st-chip"><b>SP</b> {spo.length} &middot; {h(spo)} h</span>
                <span className="st-chip"><b>TT+SP</b> {both.length} &middot; {h(both)} h</span>
                <span className="muted small">On TikTok {h([...tt, ...both])} h &middot; On Shopee {h([...spo, ...both])} h</span>
              </span>
              {byBrand.length > 1 && byBrand.length <= 12 && (
                <span className="st-group">
                  {byBrand.map(([b, list]) => <span key={b} className="st-chip" style={{ '--bc': brandEdge[b] || 'var(--neutral)' } as React.CSSProperties}><b>{b}</b> {list.length} &middot; {h(list)} h</span>)}
                </span>
              )}
            </div>
          );
        })()}
        {canStatus && shown.some(x => x.status === 'tentative' && x.host_name) && (
          <form action={setManyStatus} className="inline">
            <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="status" value="confirmed" />
            <input type="hidden" name="returnTo" value={qs({})} />
            <input type="hidden" name="ids" value={shown.filter(x => x.status === 'tentative' && x.host_name).map(x => x.id).join(',')} />
            <ConfirmButton className="primary" message={`Confirm ${shown.filter(x => x.status === 'tentative' && x.host_name).length} streams shown? Hosts will see them as confirmed.`}>
              Confirm {filtered ? 'these' : 'all'} ({shown.filter(x => x.status === 'tentative' && x.host_name).length})
            </ConfirmButton>
          </form>
        )}
        {canStatus && shown.some(x => x.status === 'confirmed') && (
          <form action={setManyStatus} className="inline">
            <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="status" value="tentative" />
            <input type="hidden" name="returnTo" value={qs({})} />
            <input type="hidden" name="ids" value={shown.filter(x => x.status === 'confirmed').map(x => x.id).join(',')} />
            <ConfirmButton className="link" message="Set these confirmed streams back to tentative?">Unconfirm</ConfirmButton>
          </form>
        )}
        </div>
      )}

      {view === 'list' && await (async () => {
        const subs = new Set((await query('SELECT host_id FROM availability_submissions WHERE month_id = $1', [m.id])).map(r => Number(r.host_id)));
        const day = (d: any) => Number(String(d).slice(8, 10));
        const av: Record<number, Record<number, number>> = {};
        for (const a of avail as any[]) { const h = Number(a.host_id), d = day(a.date); (av[h] ??= {})[d] = (av[h][d] || 0) | (1 << Number(a.hour)); }
        const busyHosts = new Set(streams.map(x => x.host_id).filter(Boolean));
        const panelHosts = hosts.filter(h => h.active || busyHosts.has(h.id))
          .map(h => ({ id: Number(h.id), name: String(h.name), max: h.max_streams_month == null ? null : Number(h.max_streams_month), submitted: subs.has(Number(h.id)),
            brands: brands.map(b => String(b.name)).filter(b => ['preferred', 'regular'].includes(prefsByHost.get(h.id)?.[b.toLowerCase()] || ''))
              .map(b => ({ name: b, preferred: prefsByHost.get(h.id)?.[b.toLowerCase()] === 'preferred' }))
              .sort((x, y) => Number(y.preferred) - Number(x.preferred)) }))
          .sort((a, b) => a.name.localeCompare(b.name));
        const today = todaySG();
        const first = df ? day(df) : today.slice(0, 7) === start.slice(0, 7) ? day(today) : 1;
        return (
          <HostPanel year={m.year} month={m.month} days={days} hosts={panelHosts} avail={av} colors={brandEdge} initialDay={first}
            salesDays={Object.fromEntries(sales.map(x => [Number(x.day), String(x.name)]))}
            streams={streams.filter(x => x.host_id).map(x => ({ id: x.id, hostId: Number(x.host_id), day: day(x.date), start: x.start_min, end: x.end_min,
              brand: String(x.brand), platform: String(x.platform), confirmed: x.status === 'confirmed', room: String(x.room || '') }))} />
        );
      })()}
      {view === 'list' && (
        <>
          <ColumnWidths table='table[data-colkey^="run-list"]' />
          <form id="bulk-streams" action={bulkEditStreams}>
            <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="returnTo" value={qs({})} />
          </form>
          <BulkStreamBar canStatus={canStatus} rooms={rooms.map(r => String(r.name))} team={team}
            hosts={hosts.map(h => ({ id: Number(h.id), name: String(h.name), active: !!h.active }))}
            brands={brands.map(b => String(b.name))} sales={[...new Set(sales.map(x => String(x.name)))]} platforms={PLATFORMS}
            minDate={start} maxDate={end} invites={published && gcalConfigured()} />
          <p className="small muted" style={{ margin: '0 0 6px' }}>Tick rows (or the box by Date for all shown) to change any column in bulk (More fields for period, host, brand, time and so on). Drag a heading&rsquo;s edge to resize a column; double-click to reset.</p>
          <div className="table-wrap sticky-matrix run-scroll" data-tour="run-table">
            <table className="compact one-line freeze6" data-colkey="run-list-v4" data-frozen="6">
              <thead>
                <tr>
                  <SortHeader label="Date" k="date" sort={sort} dir={dir} params={sortParams} before={<SelectAllBox formId="bulk-streams" />}><ColGrip col={1} /></SortHeader>
                  <SortHeader label="Start" k="start" sort={sort} dir={dir} params={sortParams}><ColGrip col={2} /></SortHeader>
                  <SortHeader label="End" k="end" sort={sort} dir={dir} params={sortParams}><ColGrip col={3} /></SortHeader>
                  <SortHeader label="Hrs" k="hours" sort={sort} dir={dir} params={sortParams}><ColGrip col={4} /></SortHeader>
                  <SortHeader label="Host" k="host" sort={sort} dir={dir} params={sortParams}><ColGrip col={5} /></SortHeader>
                  <SortHeader label="Brand" k="brand" sort={sort} dir={dir} params={sortParams}><ColGrip col={6} /></SortHeader>
                  <SortHeader label="Period" k="period" sort={sort} dir={dir} params={sortParams}><ColGrip col={7} /></SortHeader>
                  <SortHeader label="Platform" k="platform" sort={sort} dir={dir} params={sortParams}><ColGrip col={8} /></SortHeader>
                  <SortHeader label="Room" k="room" sort={sort} dir={dir} params={sortParams}><ColGrip col={9} /></SortHeader>
                  <SortHeader label="Phone" k="phone" sort={sort} dir={dir} params={sortParams}><ColGrip col={10} /></SortHeader>
                  <SortHeader label="Computer" k="computer" sort={sort} dir={dir} params={sortParams}><ColGrip col={11} /></SortHeader>
                  <SortHeader label="Admin" k="admin" sort={sort} dir={dir} params={sortParams}><ColGrip col={12} /></SortHeader>
                  <SortHeader label="Status" k="status" sort={sort} dir={dir} params={sortParams}><ColGrip col={13} /></SortHeader>
                  <th>Comments<ColGrip col={14} /></th>
                  <th data-tip={'History:\nHover the clock on a row to see every change to that stream: edits, status and comments, by whom and when.'}><span className="sr-only">History</span><ColGrip col={15} /></th>
                  <th><ColGrip col={16} /></th>
                  <th>Tags<ColGrip col={17} /></th>
                </tr>
              </thead>
              <tbody>
                {shown.map(s => (
                  <Fragment key={s.id}>
                  <tr id={'s' + s.id} className={sp.edit === String(s.id) ? 'row-editing' : s.status === 'confirmed' ? 'row-confirmed' : s.status === 'cancelled' ? 'row-cancelled' : undefined}>
                    <td className="nw"><input key={'cb' + s.id + (sp.t || '')} type="checkbox" name="ids" value={s.id} form="bulk-streams" className="row-cb" aria-label={`Tick ${s.brand} ${fmtDate(s.date)}`} />{fmtDate(s.date)}</td>
                    <td className="nw">{startOf(s)}</td>
                    <td className="nw">{endOf(s)}</td>
                    <td className="nw num" data-tip={'Hours:\nStream length \u00d7 platforms, as counted toward commitments' + (platformCount(s.platform) > 1 ? ` (${Math.round((s.end_min - s.start_min) / 6) / 10} h on ${platformCount(s.platform)} platforms)` : '') + '. KPIs and brand tiles use this; host earnings use the stream length.'}>{hoursOf(s)}</td>
                    <td className="nw" data-tip={s.host_name ? undefined : 'No host:\n' + (issues.get(s.id)?.find(i => i.tag === 'No host')?.detail || FLAG_HELP['No host'])}>
                      <PickCell runId={run.id} id={s.id} field="host" kind="text" value={s.host_id ? String(s.host_id) : ''} emptyLabel="No host"
                        options={hostOptions(s)} save={setStreamField} label={`Host for ${s.brand} ${fmtDate(s.date)}`} />
                    </td>
                    <td className="nw">
                      <PickCell runId={run.id} id={s.id} field="brand" kind="pill" value={s.brand} save={setStreamField} label={`Brand for ${fmtDate(s.date)} ${fmtRange(s.start_min, s.end_min)}`}
                        options={brandOptions(s.brand)} />
                    </td>
                    <td className="nw">
                      <PickCell runId={run.id} id={s.id} field="period" kind="badge" value={s.period} extra={s.period === 'MEGA' ? s.sale : undefined}
                        options={[{ value: 'BAU', label: 'BAU' }, { value: 'MEGA', label: 'MEGA' }]} save={setStreamField} label={`Period for ${s.brand} ${fmtDate(s.date)}`} />
                    </td>
                    <td className="nw">
                      <PickCell runId={run.id} id={s.id} field="platform" kind="text" value={s.platform}
                        options={PLATFORMS.map(p => ({ value: p, label: p }))} save={setStreamField} label={`Platform for ${s.brand} ${fmtDate(s.date)}`} />
                    </td>
                    <td className="nw">
                      {s.date >= ROOM_EDIT_FROM
                        ? <PickCell runId={run.id} id={s.id} field="room" kind="pill" value={s.room || ''} emptyLabel="No room"
                            options={roomOptions(s.room)} save={setStreamField} label={`Room for ${s.brand} ${fmtDate(s.date)}`} />
                        : s.room ? <span className="room-pill" style={{ '--bc': roomColor.get(String(s.room).toLowerCase()) || 'var(--neutral)' } as React.CSSProperties}>{s.room}</span>
                        : <span className="badge bad tip" tabIndex={0} data-tip={'No room:\n' + FLAG_HELP['No room']}>No room</span>}
                    </td>
                    {(['phone', 'computer'] as const).map(kind => (
                      <td key={kind} className="nw">
                        <PickCell runId={run.id} id={s.id} field={kind} kind="text" value={devFor(s)[kind]} emptyLabel={kind === 'phone' ? 'No phone' : 'No computer'}
                          options={deviceOptions(kind, devFor(s)[kind])} multi={kind === 'phone'} save={setStreamField} label={`${kind === 'phone' ? 'Phone' : 'Computer'} for ${s.brand} ${fmtDate(s.date)}`} />
                      </td>
                    ))}
                    <td className="nw admin-cell">
                      <AdminPicker runId={run.id} id={s.id} value={adminsFor(s)} team={team} colors={Object.fromEntries(adminColor)} save={setStreamAdmins}
                        label={`Admins for ${s.brand} ${fmtDate(s.date)}`} notNeeded={noAdminRoom(s)} />
                    </td>
                    <td className="nw">
                      {canStatus ? (
                        <form action={setStreamStatus}>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="runId" value={run.id} />
                          <input type="hidden" name="returnTo" value={qs({})} />
                          <StatusSelect key={s.id + s.status} value={s.status} label={`Status of ${s.brand} ${fmtDate(s.date)}`} />
                        </form>
                      ) : (
                        <span className={'badge tip ' + (s.status === 'confirmed' ? 'ok' : s.status === 'cancelled' ? 'bad' : 'warn')} tabIndex={0}
                          data-tip={'Status:\nOnly the people allowed to confirm streams can change this.'}>{s.status === 'confirmed' ? '\u2713 Confirmed' : s.status === 'cancelled' ? '\u2715 Cancelled' : 'Tentative'}</span>
                      )}
                      {s.status === 'cancelled' && (
                        <div className="cancel-why" data-tip={'Cancelled' + (s.cancelled_by ? ' by ' + cancelledByLabel(s.cancelled_by).toLowerCase() : '') + (s.cancelled_at ? ' ' + fmtDateTime(s.cancelled_at) : '') + ':\n' + (s.cancel_reason || 'No reason given.')}>
                          {s.cancelled_by ? cancelledByLabel(s.cancelled_by) + (s.cancel_reason ? ': ' : '') : ''}{s.cancel_reason || (s.cancelled_by ? '' : 'No reason given')}
                        </div>
                      )}
                    </td>
                    <td className="comment-cell">
                      {(() => {
                        const list = commentsBy.get(streamKey(s)) || [];
                        const last = list[list.length - 1];
                        const open = sp.c === String(s.id);
                        return (
                          <Link href={qs(open ? {} : { c: String(s.id) }) + `#s${s.id}`} className={'comment-link' + (open ? ' on' : '')}
                            data-tip={list.length ? list.slice(-5).map(c => `${who(c.author)}, ${fmtDateTime(c.created_at)}:\n${c.body}`).join('\n\n') : 'Add a comment'}>
                            <span className="comment-ico" aria-hidden="true">{'\u{1F4AC}'}</span>
                            {list.length ? <><span className="comment-n">{list.length}</span> <span className="comment-snip">{last.body}</span></> : <span className="muted">Add</span>}
                          </Link>
                        );
                      })()}
                    </td>
                    <td className="hist-cell">
                      <span className="hist-ico tip" tabIndex={0} data-tip={historyTip(s)} aria-label="Change history">
                        <svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true"><circle cx="12" cy="12" r="8.5" /><path d="M12 7.5V12l3 2" /></svg>
                        {(historyBy.get(streamKey(s)) || []).length > 0 && <span className="hist-dot" />}
                      </span>
                    </td>
                    <td className="nw">
                      <span className="row-actions">
                        <Link href={qs({ edit: String(s.id) }) + `#s${s.id}`}>Edit</Link>
                        <form action={deleteStream}>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="runId" value={run.id} />
                          <input type="hidden" name="returnTo" value={qs({})} />
                          <ConfirmButton className="link danger" message={s.status === 'confirmed'
                            ? `Delete this confirmed stream from this version?${published ? ' The host will no longer see it' + (invited.get(streamKey(s)) === 'sent' ? ' and their calendar invite is cancelled.' : '.') : ''}`
                            : 'Delete this stream from this version?'}>Delete</ConfirmButton>
                        </form>
                      </span>
                      {invited.get(streamKey(s)) === 'sent' && <span className="inv-tag sent" data-tip={'Calendar invite sent and up to date.'}>Invited</span>}
                      {invited.get(streamKey(s)) === 'pending' && <span className="inv-tag pending" data-tip={'Calendar invite not sent yet, or changed since it was sent. Tick it and press Send invites, or use Send invites above for all.'}>Invite to send</span>}
                    </td>
                    <td className="tags">
                      {s.fixed && !s.edited && <span className="badge tip" tabIndex={0} data-tip={'Pre-planned:\n' + FLAG_HELP['Pre-planned']}>Pre-planned</span>}
                      {s.auto_assigned_host && <span className="badge accent tip" tabIndex={0} data-tip={'Auto host:\n' + FLAG_HELP['Auto host']}>Auto host</span>}
                      {s.edited && <span className="badge tip" tabIndex={0} data-tip={'Edited:\n' + FLAG_HELP['Edited']}>Edited</span>}
                      {suggestionFor.has(s.id) && ['high', 'medium', 'low'].indexOf(suggestionFor.get(s.id)!.confidence) <= ['high', 'medium', 'low'].indexOf(minConf) && (
                        <Link href={qs({ ins: '1', ic: sp.ic }) + '#sugg-' + s.id} className="badge ins-tag tip"
                          data-tip={'Better slot:\nPast sales suggest ' + fmtDate(suggestionFor.get(s.id)!.to.date) + ' ' + fmtRange(suggestionFor.get(s.id)!.to.start_min, suggestionFor.get(s.id)!.to.end_min) + ' could sell more. Click to review; nothing changes until you apply it.'}>
                          &#9650; Better slot +${Math.round(suggestionFor.get(s.id)!.gain).toLocaleString('en-SG')}
                        </Link>
                      )}
                      {(deviceClash.get(s.id) || []).map(c => (
                        <span key={c.kind} className="badge bad tip" tabIndex={0} data-tip={`${c.kind === 'phone' ? 'Phone' : 'Computer'} clash:\n${c.name} is also used by ${c.others.join('; ')} at an overlapping time.`}>{c.kind === 'phone' ? 'Phone' : 'PC'} clash</span>
                      ))}
                      {(issues.get(s.id) || []).filter(i => i.tag !== 'No host' && i.tag !== 'No room').map(i => (
                        <span key={i.tag} className={'badge tip ' + i.severity} tabIndex={0} data-tip={i.tag + ':\n' + i.detail}>{SHORT_TAG[i.tag] || i.tag}</span>
                      ))}
                    </td>
                  </tr>
                  {sp.edit === String(s.id) && (
                    <tr className="comment-row edit-row">
                      <td colSpan={17}>
                        <form action={updateStream} className="comment-panel edit-panel">
                          <strong>Edit {s.brand}, {fmtDate(s.date)} {fmtRange(s.start_min, s.end_min)}</strong>
                          <input type="hidden" name="id" value={s.id} /><input type="hidden" name="runId" value={run.id} />
                          <input type="hidden" name="returnTo" value={qs({})} />
                          <div className="edit-grid">
                            <label className="field">Date<input type="date" name="date" min={start} max={end} defaultValue={s.date} required /></label>
                            <label className="field">Start
                              <input name="start" className="hhmm" defaultValue={formatTime(s.start_min)} title="Start, 24-hour clock (e.g. 20:00)" pattern="[0-2]?[0-9]:[0-5][0-9]" required />
                            </label>
                            <label className="field">End
                              <input name="end" className="hhmm" defaultValue={formatTime(s.end_min % 1440)} title="End, 24-hour clock (e.g. 22:00; 00:00 = midnight)" pattern="[0-2]?[0-9]:[0-5][0-9]" required />
                            </label>
                            <span className="field live-dur-field"><LiveDuration /></span>
                            <label className="field">Host
                              <select name="hostId" defaultValue={s.host_id ?? ''}>
                                <option value="">No host</option>
                                {hosts.map(h => <option key={h.id} value={h.id}>{h.name}{h.active ? '' : ' (inactive)'}</option>)}
                              </select>
                            </label>
                            <label className="field">Brand
                              <select name="brand" defaultValue={s.brand}>
                                {[...new Set([s.brand, ...brands.map(b => b.name)])].map(b => <option key={b}>{b}</option>)}
                              </select>
                            </label>
                            <label className="field">Period
                              <select name="period" defaultValue={s.period}><option value="BAU">BAU</option><option value="MEGA">MEGA</option></select>
                            </label>
                            <label className="field">Sale (Mega only)
                              <select name="sale" defaultValue={s.sale}>
                                <option value="">(no sale)</option>
                                {[...new Set([s.sale, ...sales.map(x => x.name)].filter(Boolean))].map(x => <option key={x}>{x}</option>)}
                              </select>
                            </label>
                            <label className="field">Platform
                              <select name="platform" defaultValue={s.platform}>{PLATFORMS.map(p => <option key={p}>{p}</option>)}</select>
                            </label>
                            <label className="field">Room
                              <select name="room" defaultValue={s.room}>
                                <option value="">None</option>
                                {[...new Set([...rooms.map(r => String(r.name)), ...(s.room ? [String(s.room)] : [])])].map(r => <option key={r}>{r}</option>)}
                              </select>
                            </label>
                          </div>
                          <div className="row-actions">
                            <button className="primary" type="submit">Save</button>
                            <Link href={qs({}) + `#s${s.id}`}>Cancel</Link>
                            <span className="small muted">Warnings re-check on save. Admin and comments are changed in the row itself.</span>
                          </div>
                        </form>
                      </td>
                    </tr>
                  )}
                  {sp.c === String(s.id) && (
                    <tr className="comment-row">
                      <td colSpan={17}>
                        {commentPanel(s, qs({}) + `#s${s.id}`)}
                      </td>
                    </tr>
                  )}
                  </Fragment>
                ))}
                {!shown.length && <tr><td colSpan={17} className="muted">No streams match.</td></tr>}
              </tbody>
            </table>
          </div>
          <FlagLegend />
          <details className="card" key={sp.t || ''}>
            <summary>Add a stream manually</summary>
            <form action={addStream} className="form-row" style={{ marginTop: 12 }}>
              <input type="hidden" name="runId" value={run.id} /><input type="hidden" name="returnTo" value={qs({})} />
              <label className="field">Date<input type="date" name="date" min={start} max={end} defaultValue={start} required /></label>
              <label className="field">Start<input type="time" name="start" step={900} defaultValue="20:00" required /></label>
              <label className="field">End<input type="time" name="end" step={900} defaultValue="22:00" required /></label>
              <span className="field live-dur-field"><LiveDuration /></span>
              <label className="field">Brand<select name="brand" required>{brands.map(b => <option key={b.name}>{b.name}</option>)}</select></label>
              <label className="field">Platform<select name="platform">{PLATFORMS.map(p => <option key={p}>{p}</option>)}</select></label>
              <label className="field">Period<select name="period"><option>BAU</option><option>MEGA</option></select></label>
              <label className="field">Sale<input name="sale" placeholder="optional" /></label>
              <label className="field">Host
                <select name="hostId" defaultValue=""><option value="">No host</option>{hosts.filter(h => h.active).map(h => <option key={h.id} value={h.id}>{h.name}</option>)}</select>
              </label>
              <label className="field">Room<select name="room" defaultValue=""><option value="">None</option>{rooms.map(r => <option key={r.name}>{r.name}</option>)}</select></label>
              <div><button className="primary" type="submit">Add stream</button></div>
            </form>
          </details>
          <details className="card">
            <summary>Rename this version</summary>
            <form action={renameRun} className="inline" style={{ marginTop: 12 }}>
              <input type="hidden" name="runId" value={run.id} />
              <input name="label" defaultValue={run.label} placeholder="Version name" />
              <button type="submit">Save</button>
            </form>
          </details>
        </>
      )}

      {view === 'calendar' && (
        <>
          <p className="small muted">
            Hover a stream for details and warnings; click it to edit, or click the speech bubble for its comments (the number is how many). Each brand has its own colour (the same as its pill in the list). <span className="badge mega">MEGA</span> = Mega stream,{' '}
            <span className="badge warn">amber</span> outline = has a warning, <span className="badge bad">red</span> outline = no host. TT = TikTok, SP = Shopee, TT+SP = both at once.
          </p>
          <MonthCalendar year={m.year} month={m.month} streams={shown.filter(x => x.status !== 'cancelled') as CalStream[]}
            saleDays={Object.fromEntries(sales.map(s => [s.day, s.name]))}
            issues={issues} colors={calColors}
            hrefFor={sid => qs({ view: 'list', show: undefined, host: undefined, sort: undefined, dir: undefined, edit: String(sid) }) + '#s' + sid}
            commentHref={sid => qs({ c: String(sid) })} commentCount={Object.fromEntries(streams.map(x => [x.id, commentCount(x)]))} />
          <FlagLegend />
        </>
      )}

      {view === 'grid' && <RoomGrid runId={run.id} streams={streams} rooms={rooms.map(r => r.name)} start={start} days={days} colors={brandEdge}
        commentHref={sid => qs({ c: String(sid) })} commentCount={Object.fromEntries(streams.map(x => [x.id, commentCount(x)]))} />}

      {(view === 'calendar' || view === 'grid') && (() => {
        const cs = sp.c ? allStreams.find(x => String(x.id) === sp.c) : undefined;
        if (!cs) return null;
        return (
          <div className="comment-modal" role="dialog" aria-modal="true">
            <Link href={qs({})} scroll={false} className="comment-modal-bg" aria-label="Close comments" />
            <div className="comment-modal-box">
              <p className="small muted" style={{ margin: '0 0 6px' }}>{cs.host_name || 'No host'} · {cs.platform}{cs.room ? ' · ' + cs.room : ''}</p>
              {commentPanel(cs, qs({}))}
            </div>
          </div>
        );
      })()}

      {view === 'summary' && (
        <>
          <p className="muted small">{run.message} These figures are from when the scheduler ran; manual edits since then are not reflected.</p>
          {(run.sections as SummarySection[]).map(sec => (
            <div key={sec.title}>
              <h2>{sec.title}</h2>
              <div className="table-wrap">
                <table className="compact">
                  <thead><tr>{sec.headers.map(h => <th key={h}>{h}</th>)}</tr></thead>
                  <tbody>
                    {sec.rows.map((r, i) => (
                      <tr key={i}>
                        {r.map((c, j) => {
                          const text = String(c);
                          const cls = text === 'UNFULFILLED' || text.startsWith('UNASSIGNED') ? 'badge bad'
                            : text === 'Fully Allocated' ? 'badge ok' : text === 'WARNING' ? 'badge warn' : '';
                          return <td key={j} colSpan={r.length === 1 ? sec.headers.length : undefined}>{cls ? <span className={cls}>{text}</span> : text}</td>;
                        })}
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          ))}
        </>
      )}
    </>
  );
}

function RoomGrid({ runId, streams, rooms, start, days, colors, commentHref, commentCount }: { runId: number; streams: any[]; rooms: string[]; start: string; days: number; colors: Record<string, string>;
  commentHref: (id: number) => string; commentCount: Record<number, number> }) {
  const prefix = start.slice(0, 8);
  const inCell = (date: string, slot: number, room: string) => streams
    .filter(s => s.date === date && s.room === room && s.start_min < START_MINS[slot] + 120 && START_MINS[slot] < s.end_min);
  const movable = (date: string) => date >= ROOM_EDIT_FROM;
  return (
    <RoomDrag runId={runId}>
    <p className="small muted">Drag a stream to another slot, room or day to move it (it keeps its length, host and platform). Warnings are re-checked straight away.</p>
    <div className="table-wrap">
      <table className="compact room-grid">
        <thead><tr><th>Date</th><th>Time</th>{rooms.map(r => <th key={r}>{r}</th>)}</tr></thead>
        <tbody>
          {Array.from({ length: days }, (_, i) => prefix + String(i + 1).padStart(2, '0')).map(date => SLOTS.map((slot, si) => (
            <tr key={date + si} className={si === 0 ? 'day-start' : undefined}>
              {si === 0 && <td rowSpan={SLOTS.length} className="nw" style={{ fontWeight: 600 }}>{fmtDate(date)}</td>}
              <td className="small muted nw">{slot}</td>
              {rooms.map(r => (
                <td key={r} className="small" {...(movable(date) ? { 'data-date': date, 'data-start': String(START_MINS[si]), 'data-room': r } : {})}>
                  {inCell(date, si, r).map(s => (
                    <div key={s.id} id={s.start_min >= START_MINS[si] && s.start_min < START_MINS[si] + 120 ? 's' + s.id : undefined}
                      {...(movable(date) ? { draggable: true, 'data-sid': String(s.id), 'data-confirmed': s.status === 'confirmed' ? '1' : '0',
                        'data-label': `${s.brand} ${fmtDate(s.date)} ${fmtRange(s.start_min, s.end_min)}`, className: 'drag-item' } : {})}>
                      <BrandPill brand={s.brand} color={colors[s.brand]} /> {s.platform}{' '}
                      <span className="muted">{s.host_name || 'No host'}{s.start_min !== START_MINS[si] ? ' (' + fmtRange(s.start_min, s.end_min) + ')' : ''}</span>{' '}
                      <CommentLink href={commentHref(s.id)} count={commentCount[s.id] || 0} />
                    </div>
                  ))}
                </td>
              ))}
            </tr>
          )))}
        </tbody>
      </table>
    </div>
    </RoomDrag>
  );
}

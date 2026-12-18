import Link from 'next/link';
import { notFound } from 'next/navigation';
import { query, one } from '@/lib/db';
import { monthLabel, monthRange } from '@/lib/data';
import { fmtDate, formatTime, MONTH_NAMES } from '@/lib/format';
import { requireAdmin } from '@/lib/auth';
import { loadBrandColors } from '@/lib/brandPalette';
import { splitMulti } from '@/lib/multi';
import FilterForm from '@/components/FilterForm';
import MultiFilter from '@/components/MultiFilter';
import ImageDownload from '@/components/ImageDownload';
import { countedHours, platformCount } from '@/lib/brandStats';

type SP = { brand?: string; df?: string; dt?: string; st?: string; lay?: string; nohost?: string; title?: string };
const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Client view: a clean, read-only picture of the schedule to send to a brand. Only what a client needs
 * (day, time, platform, sale, host); nothing internal (rooms, devices, admins, comments, warnings).
 * Cancelled streams are always left out. Download PNG / Copy image turn the card into a picture.
 */
export default async function ClientView({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<SP> }) {
  await requireAdmin();
  const { id } = await params;
  const sp = await searchParams;
  const run = await one('SELECT * FROM schedule_runs WHERE id = $1', [Number(id)]);
  if (!run) notFound();
  const m = (await one('SELECT * FROM months WHERE id = $1', [run.month_id]))!;
  const { start, end } = monthRange(m.year, m.month);
  const [rows, brands, saleDays] = await Promise.all([
    query(`SELECT * FROM scheduled_streams WHERE run_id = $1 AND status <> 'cancelled' ORDER BY date, start_min, brand`, [run.id]),
    query('SELECT name FROM brands ORDER BY sort_order, name'),
    query('SELECT name, day FROM sale_days WHERE month_id = $1 ORDER BY day', [m.id]),
  ]);

  const isoOk = (v?: string) => (v && /^\d{4}-\d{2}-\d{2}$/.test(v) && v >= start && v <= end ? v : '');
  const df = isoOk(sp.df), dt = isoOk(sp.dt);
  const from = df || start, to = dt && dt >= from ? dt : end;
  const brandSel = splitMulti(sp.brand).map(b => b.toLowerCase());
  const confirmedOnly = sp.st === 'confirmed';
  const layout = sp.lay === 'cal' ? 'calendar' : 'list';
  const showHost = sp.nohost !== '1';

  const streams = rows.filter(s =>
    s.date >= from && s.date <= to &&
    (!brandSel.length || brandSel.includes(String(s.brand).toLowerCase())) &&
    (!confirmedOnly || s.status === 'confirmed'));
  const tentativeLeft = confirmedOnly ? 0 : streams.filter(s => s.status !== 'confirmed').length;

  const brandNames = [...new Set(streams.map(s => String(s.brand)))];
  const pickedNames = brandSel.length
    ? brandSel.map(b => String(brands.find(x => String(x.name).toLowerCase() === b)?.name ?? b))
    : brandNames;
  const multiBrand = brandNames.length > 1;
  const edge = await loadBrandColors(brandNames);
  const colorOf = (b: string) => edge[b] || '#64748b';

  const hours = streams.reduce((t, s) => t + countedHours(s), 0);
  const r1 = (n: number) => Math.round(n * 10) / 10;
  const megaHours = streams.filter(s => s.period === 'MEGA').reduce((t, s) => t + countedHours(s), 0);
  const bauHours = hours - megaHours;
  const tt = streams.filter(s => /tiktok/i.test(s.platform)).length;
  const sh = streams.filter(s => /shopee/i.test(s.platform)).length;
  const days = new Set(streams.map(s => s.date)).size;
  const saleOn = new Map<string, string>();
  saleDays.forEach(d => {
    const iso = `${m.year}-${String(m.month + 1).padStart(2, '0')}-${String(d.day).padStart(2, '0')}`;
    saleOn.set(iso, saleOn.has(iso) ? saleOn.get(iso) + ', ' + d.name : String(d.name));
  });
  const time = (s: any) => `${formatTime(s.start_min % 1440)} – ${formatTime(s.end_min % 1440)}`;
  const hrs = (s: any) => `${Math.round(countedHours(s) * 10) / 10}h`;
  const anyDual = streams.some(s => platformCount(s.platform) > 1);
  const platformChips = (p: string) => {
    const out: string[] = [];
    if (/tiktok/i.test(p)) out.push('TikTok');
    if (/shopee/i.test(p)) out.push('Shopee');
    return out.length ? out : [p];
  };
  const Chips = ({ p }: { p: string }) => (
    <span className="cv-chips">{platformChips(p).map(c => <span key={c} className={'cv-chip ' + (c === 'TikTok' ? 'tt' : c === 'Shopee' ? 'sp' : '')}>{c}</span>)}</span>
  );

  const byDate = new Map<string, typeof streams>();
  streams.forEach(s => byDate.set(s.date, [...(byDate.get(s.date) || []), s]));

  // Calendar weeks (Monday first) covering the chosen dates.
  const toDate = (iso: string) => { const [y, mo, d] = iso.split('-').map(Number); return new Date(Date.UTC(y, mo - 1, d)); };
  const iso = (d: Date) => d.toISOString().slice(0, 10);
  const first = toDate(from);
  first.setUTCDate(first.getUTCDate() - ((first.getUTCDay() + 6) % 7));
  const weeks: string[][] = [];
  for (const d = first; iso(d) <= to;) {
    const w: string[] = [];
    for (let i = 0; i < 7; i++) { w.push(iso(d)); d.setUTCDate(d.getUTCDate() + 1); }
    weeks.push(w);
  }

  const fmtShort = (isoDate: string) => { const [, mo, d] = isoDate.split('-').map(Number); return `${d} ${MONTH_NAMES[mo - 1].slice(0, 3)}`; };
  const rangeLabel = from === start && to === end ? monthLabel(m.year, m.month) : `${fmtShort(from)} – ${fmtShort(to)} ${m.year}`;
  const title = (sp.title || '').trim() || 'Livestream schedule';
  const today = new Date().toLocaleDateString('en-SG', { timeZone: process.env.APP_TIMEZONE || 'Asia/Singapore', day: 'numeric', month: 'short', year: 'numeric' });
  const fileName = `${pickedNames.length === 1 ? pickedNames[0] : 'livestreams'}-${rangeLabel}`.replace(/[^a-z0-9]+/gi, '-').replace(/^-|-$/g, '').toLowerCase() + '.png';
  const base = `/admin/runs/${run.id}`;

  return (
    <div>
      <p className="muted small"><Link href={base}>← Back to the schedule</Link></p>
      <h1>Client view</h1>
      <p className="muted">A simple picture of the schedule to send to a client. Rooms, devices, admins, comments and warnings are left out, and so are cancelled streams.</p>

      <div className="card">
        <FilterForm className="filters cv-controls">
          <MultiFilter name="brand" label="Brands" allLabel="All brands" noun="brands"
            value={brandSel.map(b => String(brands.find(x => String(x.name).toLowerCase() === b)?.name ?? b))}
            options={brands.map(b => ({ value: String(b.name), label: String(b.name) }))} />
          <label>From <input type="date" name="df" defaultValue={df} min={start} max={end} /></label>
          <label>To <input type="date" name="dt" defaultValue={dt} min={start} max={end} /></label>
          <label>Show
            <select name="st" defaultValue={confirmedOnly ? 'confirmed' : ''}>
              <option value="">Confirmed and tentative</option>
              <option value="confirmed">Confirmed only</option>
            </select>
          </label>
          <label>Layout
            <select name="lay" defaultValue={layout === 'calendar' ? 'cal' : ''}>
              <option value="">List</option>
              <option value="cal">Calendar</option>
            </select>
          </label>
          <label>Host
            <select name="nohost" defaultValue={showHost ? '' : '1'}>
              <option value="">Show host</option>
              <option value="1">Hide host</option>
            </select>
          </label>
          <label>Title <input name="title" defaultValue={sp.title || ''} placeholder="Livestream schedule" /></label>
        </FilterForm>
        <div className="cv-actions">
          <ImageDownload targetId="client-card" fileName={fileName} />
          {tentativeLeft > 0 && <span className="muted small">Includes {tentativeLeft} tentative stream{tentativeLeft === 1 ? '' : 's'}. Pick Confirmed only to leave them out.</span>}
        </div>
      </div>

      <div className="cv-wrap">
        <div id="client-card" className={'cv-card ' + (layout === 'list' ? 'cv-list-card' : 'cv-cal-card')}>
          <div className="cv-head">
            <div>
              <div className="cv-kicker">{title}</div>
              <div className="cv-title">{pickedNames.length ? pickedNames.join(' · ') : 'All brands'}</div>
              <div className="cv-sub">{rangeLabel}</div>
            </div>
            <div className="cv-stats-wrap">
              <div className="cv-stats">
                <div><b>{streams.length}</b><span>streams</span></div>
                <div><b>{r1(hours)}</b><span>hours</span></div>
                <div><b>{days}</b><span>days</span></div>
                {tt > 0 && sh > 0 && <div><b>{tt} / {sh}</b><span>TikTok / Shopee</span></div>}
              </div>
              <div className="cv-split"><span>BAU <b>{r1(bauHours)}h</b></span><span>Mega <b>{r1(megaHours)}h</b></span></div>
            </div>
          </div>

          {streams.length === 0 ? (
            <div className="cv-empty">No streams for these choices.</div>
          ) : layout === 'calendar' ? (
            <div className="cv-cal">
              {DOW.map(d => <div key={d} className="cv-dow">{d}</div>)}
              {weeks.flat().map(d => {
                const inRange = d >= from && d <= to;
                const list = inRange ? byDate.get(d) || [] : [];
                const sale = inRange ? saleOn.get(d) : '';
                return (
                  <div key={d} className={'cv-day' + (inRange ? '' : ' out') + (sale ? ' sale' : '')}>
                    <div className="cv-dnum"><span>{Number(d.slice(8))}</span>{sale && <span className="cv-sale">{sale}</span>}</div>
                    {list.map(s => (
                      <div key={s.id} className="cv-item" style={{ borderLeftColor: colorOf(s.brand), background: `linear-gradient(${colorOf(s.brand)}1a, ${colorOf(s.brand)}1a) #ffffff` }}>
                        <div className="cv-time">{formatTime(s.start_min % 1440)}–{formatTime(s.end_min % 1440)}</div>
                        {multiBrand && <div className="cv-brand" style={{ color: colorOf(s.brand) }}>{s.brand}</div>}
                        <div className="cv-meta"><Chips p={s.platform} />{showHost && s.host_name && <span className="cv-host">{s.host_name}</span>}</div>
                      </div>
                    ))}
                  </div>
                );
              })}
            </div>
          ) : (
            <table className="cv-table">
              <thead>
                <tr><th>Date</th><th>Time</th><th>Hours</th>{multiBrand && <th>Brand</th>}<th>Platform</th><th>Sale</th>{showHost && <th>Host</th>}</tr>
              </thead>
              <tbody>
                {[...byDate.entries()].map(([d, list]) => list.map((s, i) => (
                  <tr key={s.id} className={i === 0 ? 'first' : ''}>
                    <td className="cv-date">{i === 0 ? fmtDate(d) : ''}</td>
                    <td className="cv-time">{time(s)}</td>
                    <td>{hrs(s)}</td>
                    {multiBrand && <td><span className="cv-dot" style={{ background: colorOf(s.brand) }} />{s.brand}</td>}
                    <td><Chips p={s.platform} /></td>
                    <td>{s.period === 'MEGA' ? (s.sale || saleOn.get(d) || 'Mega sale') : ''}</td>
                    {showHost && <td>{s.host_name}</td>}
                  </tr>
                )))}
              </tbody>
            </table>
          )}

          <div className="cv-foot">
            {multiBrand && layout === 'calendar' && (
              <span className="cv-legend">{brandNames.map(b => <span key={b}><span className="cv-dot" style={{ background: colorOf(b) }} />{b}</span>)}</span>
            )}
            <span>Times in SGT{anyDual ? ' · Hours count each platform (2 h on TikTok & Shopee = 4 h)' : ''}{tentativeLeft > 0 ? ' · Subject to final confirmation' : ''} · Updated {today}</span>
          </div>
        </div>
      </div>
    </div>
  );
}

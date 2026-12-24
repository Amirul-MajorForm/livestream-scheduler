import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getUser } from '@/lib/auth';
import { query, tx } from '@/lib/db';
import { ensureMonth, monthLabel, type MonthRow } from '@/lib/data';
import { readStreamFileYears, type SheetStream } from '@/lib/streamImport';
import { streamKey } from '@/lib/streamLog';
import { logActivity } from '@/lib/activity';
const c_log = (email: string, detail: string) => logActivity('/admin/import', detail, email);

export const maxDuration = 120;

/**
 * Ops only. Multipart form: `file` (.xlsx), `year`, `mode` = "preview" | "import", and for import
 * `months` (comma-separated 0-based month numbers).
 *
 * Import, per chosen month: saves the sheet's streams as a new schedule version
 * ("Imported from sheet"), publishes it, and stores each stream's sales, payment status, rate
 * version, tier and recorded talent fee. Earlier versions are kept, so it can be undone by
 * publishing a previous version. The file is re-read on import, so the preview can't be tampered with.
 */
export async function POST(req: Request) {
  const user = await getUser();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const form = await req.formData().catch(() => null);
  const file = form?.get('file');
  const mode = String(form?.get('mode') || 'preview');
  const yearRaw = String(form?.get('year') || 'all');
  const year: number | 'all' = yearRaw === 'all' ? 'all' : Number(yearRaw);
  if (!(file instanceof File) || !file.size) return NextResponse.json({ error: 'Choose the .xlsx file' }, { status: 400 });
  if (file.size > 25 * 1024 * 1024) return NextResponse.json({ error: 'That file is too large (25 MB max)' }, { status: 400 });
  if (!['preview', 'import', 'fees'].includes(mode) || (year !== 'all' && !(year >= 2020 && year <= 2100))) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

  const [hosts, brands, months] = await Promise.all([
    query<{ id: number; name: string }>('SELECT id, name FROM hosts'),
    query<{ name: string }>('SELECT name FROM brands'),
    query(`SELECT m.*, r.label AS run_label, (SELECT count(*)::int FROM scheduled_streams s WHERE s.run_id = m.published_run_id) AS run_streams
      FROM months m LEFT JOIN schedule_runs r ON r.id = m.published_run_id`),
  ]);
  let perYear;
  try { perYear = await readStreamFileYears(await file.arrayBuffer(), year === 'all' ? 'all' : [year], { hosts, brands }); }
  catch (e) { return NextResponse.json({ error: (e as Error).message }, { status: 400 }); }
  const parsed = {
    sheet: perYear.filter(p => p.file.streams.length).map(p => `${p.year}: ${p.file.sheet}`).join(', '),
    streams: perYear.flatMap(p => p.file.streams),
    skipped: perYear.flatMap(p => p.file.skipped),
    unknownHosts: [...new Set(perYear.flatMap(p => p.file.unknownHosts))].sort(),
    unknownBrands: [...new Set(perYear.flatMap(p => p.file.unknownBrands))].sort(),
  };
  if (!parsed.streams.length) {
    return NextResponse.json({ error: year === 'all'
      ? 'No streams found in this file.'
      : `No ${year} streams in this file. The 2025 streams are in the Master Availability Sheet (Availability 2025 tab); the Revenue Sheet only has 2026.` }, { status: 400 });
  }

  // Months are keyed "YYYY-M" (month 0-based) so one file can hold several years.
  const keyOf = (s: SheetStream) => `${Number(s.date.slice(0, 4))}-${Number(s.date.slice(5, 7)) - 1}`;
  const byMonth = new Map<string, SheetStream[]>();
  parsed.streams.forEach(s => { const k = keyOf(s); byMonth.set(k, [...(byMonth.get(k) || []), s]); });
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10); // Singapore date
  const summary = [...byMonth].map(([key, list]) => {
    const [y, mo] = key.split('-').map(Number);
    const inApp = months.find(m => m.year === y && m.month === mo);
    return {
      key, year: y, month: mo, label: monthLabel(y, mo),
      started: `${y}-${String(mo + 1).padStart(2, '0')}-01` <= today,
      streams: list.length,
      withSales: list.filter(s => s.tiktok_gmv != null || s.shopee_gmv != null).length,
      gmv: Math.round(list.reduce((a, s) => a + (s.tiktok_gmv ?? 0) + (s.shopee_gmv ?? 0), 0) * 100) / 100,
      fees: Math.round(list.reduce((a, s) => a + (s.fee ?? 0), 0) * 100) / 100,
      published: inApp?.published_run_id ? { label: inApp.run_label || 'a version', streams: inApp.run_streams } : null,
    };
  }).sort((a, b) => a.year - b.year || a.month - b.month);
  const cancelled = parsed.skipped.filter(s => s.reason === 'Cancelled').length;
  const problems = parsed.skipped.filter(s => s.reason !== 'Cancelled');

  if (mode === 'preview') {
    return NextResponse.json({ sheet: parsed.sheet, months: summary, cancelled, problems, unknownHosts: parsed.unknownHosts, unknownBrands: parsed.unknownBrands });
  }

  // Talent fees only: put each imported stream's fee back to exactly what the sheet records
  // (earlier imports added an agency share on top). Schedules and other sales are left alone.
  if (mode === 'fees') {
    const monthId = new Map(months.map(m => [`${m.year}-${m.month}`, m.id as number]));
    let updated = 0, unchanged = 0, notFound = 0, before = 0, after = 0;
    await tx(async c => {
      for (const [key, list] of byMonth) {
        const id = monthId.get(key);
        if (id == null) { notFound += list.filter(s => s.fee != null).length; continue; }
        for (const s of list) {
          if (s.fee == null) continue;
          const r = (await c.query(`UPDATE stream_sales x SET recorded_fee = $7 FROM (SELECT id, recorded_fee AS old FROM stream_sales
              WHERE month_id = $1 AND date = $2 AND start_min = $3 AND brand = $4 AND platform = $5 AND host_name = $6 AND source = 'sheet' AND recorded_fee IS NOT NULL) o
            WHERE x.id = o.id RETURNING o.old`, [id, s.date, s.start_min, s.brand, s.platform, s.host_name, s.fee])).rows;
          if (!r.length) { notFound++; continue; }
          before += Number(r[0].old); after += s.fee;
          if (Math.abs(Number(r[0].old) - s.fee) > 0.005) updated++; else unchanged++;
        }
      }
    });
    await c_log(user.email, `Updated ${updated} talent fees from ${file.name}`);
    revalidatePath('/admin');
    return NextResponse.json({ fees: { updated, unchanged, notFound, before: Math.round(before * 100) / 100, after: Math.round(after * 100) / 100 } });
  }

  const chosen = String(form?.get('months') || '').split(',').filter(k => byMonth.has(k));
  if (!chosen.length) return NextResponse.json({ error: 'Tick at least one month' }, { status: 400 });
  const done: { label: string; streams: number; sales: number; runId: number; monthId: number }[] = [];
  for (const key of chosen) {
    const [y, month] = key.split('-').map(Number);
    const m: MonthRow = await ensureMonth(y, month);
    const list = byMonth.get(key)!;
    const res = await tx(async c => {
      const run = (await c.query(`INSERT INTO schedule_runs(month_id, label, created_by, message, stats, sections, warnings)
        VALUES ($1, $2, $3, $4, '{"imported": true}', '[]', '[]') RETURNING id`,
        [m.id, 'Imported from sheet', user.id, `${list.length} streams imported from ${file.name} (${parsed.sheet} tab) on ${new Date().toISOString().slice(0, 10)}.`])).rows[0];
      for (const s of list) {
        await c.query(`INSERT INTO scheduled_streams(run_id, date, start_min, end_min, host_id, host_name, brand, period, sale, platform, room, fixed, status, confirmed_at)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,'',$9,$10,false,$11,$12)`,
          [run.id, s.date, s.start_min, s.end_min, s.host_id, s.host_name, s.brand, s.period, s.platform, s.room,
            s.approved ? 'confirmed' : 'tentative', s.approved ? new Date() : null]);
        if (s.admin) await c.query(`INSERT INTO stream_admins (month_id, stream_key, admin, updated_by) VALUES ($1,$2,$3,$4)
            ON CONFLICT (month_id, stream_key) DO UPDATE SET admin = EXCLUDED.admin, updated_by = EXCLUDED.updated_by, updated_at = now()`,
          [m.id, streamKey(s), s.admin, user.email]);
      }
      await c.query('UPDATE months SET published_run_id = $2 WHERE id = $1', [m.id, run.id]);
      // Re-importing a month replaces the sales that came from the sheet; sales typed in the app for other streams stay.
      await c.query(`DELETE FROM stream_sales WHERE month_id = $1 AND source = 'sheet'`, [m.id]);
      let sales = 0;
      const seen = new Set<string>();
      for (const s of list) {
        // Streams that haven't happened yet: the sheet already shows a base-only fee; leave them for the team to fill in.
        const future = s.date > today && s.tiktok_gmv == null && s.shopee_gmv == null;
        if (future || (s.tiktok_gmv == null && s.shopee_gmv == null && s.fee == null && !s.pay_status && !s.notes)) continue;
        const k = [s.date, s.start_min, s.brand, s.platform, s.host_name].join('|');
        if (seen.has(k)) continue; // two identical rows: the first one's sales are kept
        seen.add(k);
        await c.query(`INSERT INTO stream_sales (month_id, date, start_min, brand, platform, host_name, end_min, period, tiktok_gmv, shopee_gmv,
            pay_status, notes, updated_by, rate_label, tier, recorded_fee, fee_blank, source)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'sheet')
          ON CONFLICT (month_id, date, start_min, brand, platform, host_name) DO UPDATE SET
            end_min = EXCLUDED.end_min, period = EXCLUDED.period, tiktok_gmv = EXCLUDED.tiktok_gmv, shopee_gmv = EXCLUDED.shopee_gmv,
            pay_status = EXCLUDED.pay_status, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = now(),
            rate_label = EXCLUDED.rate_label, tier = EXCLUDED.tier, recorded_fee = EXCLUDED.recorded_fee, fee_blank = EXCLUDED.fee_blank, source = 'sheet'`,
          [m.id, s.date, s.start_min, s.brand, s.platform, s.host_name, s.end_min, s.period, s.tiktok_gmv, s.shopee_gmv,
            s.pay_status, s.notes, user.id, s.rate_label, s.tier, s.fee,
            s.fee == null && (s.tiktok_gmv != null || s.shopee_gmv != null)]);
        sales++;
      }
      return { runId: run.id as number, sales };
    });
    done.push({ label: monthLabel(y, month), streams: list.length, sales: res.sales, runId: res.runId, monthId: m.id });
  }
  revalidatePath('/admin');
  return NextResponse.json({ imported: done });
}

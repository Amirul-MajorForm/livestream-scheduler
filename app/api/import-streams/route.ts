import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getUser } from '@/lib/auth';
import { query, tx } from '@/lib/db';
import { ensureMonth, monthLabel, type MonthRow } from '@/lib/data';
import { readStreamFileYears, type SheetStream } from '@/lib/streamImport';
import { streamKey } from '@/lib/streamLog';
import { logActivity } from '@/lib/activity';
import { loadRates } from '@/lib/rates';
import { ratesCover } from '@/lib/earnings';

export const maxDuration = 120;
const TYPED_NOTE = 'Typed in the sheet';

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
  if (!['preview', 'import', 'sales'].includes(mode) || (year !== 'all' && !(year >= 2020 && year <= 2100))) return NextResponse.json({ error: 'Bad request' }, { status: 400 });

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

  // Sales only: match each sheet row to a stream already in the app's published schedule (same date, start,
  // brand and platform; the host breaks ties) and update its GMV, payment status, rate version, tier and talent
  // fee. The schedule itself isn't touched. Rows with no GMV yet are skipped, so they never wipe sales.
  if (mode === 'sales') {
    const apply = form?.get('apply') === '1';
    const rates = await loadRates();
    const num = (v: unknown) => (v == null ? null : Math.round(Number(v) * 100) / 100);
    const same = (a: unknown, b: number | null) => num(a) === (b == null ? null : Math.round(b * 100) / 100);
    const res = { updated: 0, added: 0, unchanged: 0, blank: 0, notInSchedule: [] as string[], changes: [] as string[] };
    const work = async (c: { query: (q: string, a?: unknown[]) => Promise<{ rows: any[] }> }) => {
      for (const [key, list] of byMonth) {
        const [y, mo] = key.split('-').map(Number);
        const m = months.find(x => x.year === y && x.month === mo);
        const sched = m?.published_run_id ? (await c.query(`SELECT date::text AS date, start_min, end_min, brand, platform, host_name, period
          FROM scheduled_streams WHERE run_id = $1 AND status <> 'cancelled'`, [m.published_run_id])).rows : [];
        const sales = m ? (await c.query('SELECT * FROM stream_sales WHERE month_id = $1', [m.id])).rows : [];
        const saleBy = new Map(sales.map(x => [[String(x.date instanceof Date ? x.date.toISOString().slice(0, 10) : x.date), x.start_min, x.brand, x.platform, x.host_name].join('|'), x]));
        const usedSched = new Set<number>();
        for (const s of list) {
          if (s.tiktok_gmv == null && s.shopee_gmv == null) { res.blank++; continue; } // no sales yet (future streams show a base-only fee)
          const label = `${s.date} ${String(Math.floor(s.start_min / 60)).padStart(2, '0')}:${String(s.start_min % 60).padStart(2, '0')} ${s.brand} ${s.platform}${s.host_name ? ' (' + s.host_name + ')' : ''}`;
          const cands = sched.map((st, i) => ({ st, i })).filter(({ st, i }) => !usedSched.has(i) && st.date === s.date && st.start_min === s.start_min
            && st.brand.toLowerCase() === s.brand.toLowerCase() && st.platform.toLowerCase() === s.platform.toLowerCase());
          const hit = cands.find(({ st }) => (st.host_name || '') === s.host_name) ?? cands[0];
          if (!m || !hit) { res.notInSchedule.push(`Row ${s.row}: ${label}`); continue; }
          usedSched.add(hit.i);
          const st = hit.st;
          const k = [st.date, st.start_min, st.brand, st.platform, st.host_name || ''].join('|');
          const old = saleBy.get(k);
          const feeBlank = s.fee == null && (s.tiktok_gmv != null || s.shopee_gmv != null);
          const next = {
            tiktok: s.tiktok_gmv, shopee: s.shopee_gmv,
            pay: s.pay_status || old?.pay_status || '', label: s.rate_label || old?.rate_label || '', tier: s.tier || old?.tier || '', fee: s.fee,
          };
          // The sheet's fee only matters where Payment rates don't cover the stream; elsewhere the rates work it out.
          const sheetFee = !ratesCover(rates, { date: st.date, brand: st.brand, period: st.period, platform: st.platform }, next.label);
          // A fee typed into the sheet (not its formula) is an exception; one keyed in the app is kept.
          const exc = s.fee_typed ? { fee: s.fee, note: TYPED_NOTE }
            : old?.fee_exception != null && old.fee_exception_note !== TYPED_NOTE ? { fee: num(old.fee_exception), note: old.fee_exception_note as string }
            : { fee: null, note: '' };
          const excChanged = !same(old?.fee_exception ?? null, exc.fee);
          const changed = !old || !same(old.tiktok_gmv, next.tiktok) || !same(old.shopee_gmv, next.shopee) || (sheetFee && !same(old.recorded_fee, next.fee)) || excChanged
            || old.pay_status !== next.pay || old.rate_label !== next.label || old.tier !== next.tier;
          if (!changed) { res.unchanged++; continue; }
          if (old) res.updated++; else res.added++;
          if (res.changes.length < 200) {
            const gmv = (t: number | null, p: number | null) => (t == null && p == null ? '-' : '$' + ((t ?? 0) + (p ?? 0)).toLocaleString('en-SG', { maximumFractionDigits: 2 }));
            const g0 = old ? gmv(num(old.tiktok_gmv), num(old.shopee_gmv)) : '-', g1 = gmv(next.tiktok, next.shopee);
            const gmvMoved = !old || !same(old.tiktok_gmv, next.tiktok) || !same(old.shopee_gmv, next.shopee);
            res.changes.push(`${label}: ${gmvMoved ? `GMV ${g0} → ${g1}` : `GMV ${g1}`}`
              + (sheetFee && old && !same(old.recorded_fee, next.fee) ? `, sheet fee (no Payment rate covers it) ${old.recorded_fee == null ? 'none' : '$' + num(old.recorded_fee)} → ${next.fee == null ? 'none' : '$' + next.fee}` : '')
              + (old && old.pay_status !== next.pay ? `, ${old.pay_status || 'no status'} → ${next.pay}` : '')
              + (excChanged ? (exc.fee != null ? `, fee exception $${exc.fee} (typed in the sheet)` : ', fee exception removed (the sheet uses the formula again)') : ''));
          }
          if (!apply) continue;
          await c.query(`INSERT INTO stream_sales (month_id, date, start_min, brand, platform, host_name, end_min, period, tiktok_gmv, shopee_gmv,
              pay_status, notes, updated_by, rate_label, tier, recorded_fee, fee_blank, source, fee_exception, fee_exception_note)
            VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'sheet',$18,$19)
            ON CONFLICT (month_id, date, start_min, brand, platform, host_name) DO UPDATE SET
              tiktok_gmv = EXCLUDED.tiktok_gmv, shopee_gmv = EXCLUDED.shopee_gmv, pay_status = EXCLUDED.pay_status,
              notes = CASE WHEN EXCLUDED.notes <> '' THEN EXCLUDED.notes ELSE stream_sales.notes END,
              updated_by = EXCLUDED.updated_by, updated_at = now(), rate_label = EXCLUDED.rate_label, tier = EXCLUDED.tier,
              recorded_fee = EXCLUDED.recorded_fee, fee_blank = EXCLUDED.fee_blank, source = 'sheet',
              fee_exception = EXCLUDED.fee_exception, fee_exception_note = EXCLUDED.fee_exception_note`,
            [m.id, st.date, st.start_min, st.brand, st.platform, st.host_name || '', st.end_min, st.period, next.tiktok, next.shopee,
              next.pay, s.notes, user.id, next.label, next.tier, next.fee, feeBlank, exc.fee, exc.note]);
        }
      }
    };
    if (apply) await tx(work as never); else await work({ query: async (q, a) => ({ rows: await query(q, a as never[]) }) });
    if (apply && res.updated + res.added) {
      await logActivity('/admin/import', `Updated sales for ${res.updated + res.added} streams from ${file.name}`, user.email);
      revalidatePath('/admin');
    }
    return NextResponse.json({ sales: { ...res, applied: apply } });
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
            pay_status, notes, updated_by, rate_label, tier, recorded_fee, fee_blank, source, fee_exception, fee_exception_note)
          VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12,$13,$14,$15,$16,$17,'sheet',$18,$19)
          ON CONFLICT (month_id, date, start_min, brand, platform, host_name) DO UPDATE SET
            end_min = EXCLUDED.end_min, period = EXCLUDED.period, tiktok_gmv = EXCLUDED.tiktok_gmv, shopee_gmv = EXCLUDED.shopee_gmv,
            pay_status = EXCLUDED.pay_status, notes = EXCLUDED.notes, updated_by = EXCLUDED.updated_by, updated_at = now(),
            rate_label = EXCLUDED.rate_label, tier = EXCLUDED.tier, recorded_fee = EXCLUDED.recorded_fee, fee_blank = EXCLUDED.fee_blank, source = 'sheet',
            fee_exception = EXCLUDED.fee_exception, fee_exception_note = EXCLUDED.fee_exception_note`,
          [m.id, s.date, s.start_min, s.brand, s.platform, s.host_name, s.end_min, s.period, s.tiktok_gmv, s.shopee_gmv,
            s.pay_status, s.notes, user.id, s.rate_label, s.tier, s.fee,
            s.fee == null && (s.tiktok_gmv != null || s.shopee_gmv != null),
            s.fee_typed ? s.fee : null, s.fee_typed ? TYPED_NOTE : '']);
        sales++;
      }
      return { runId: run.id as number, sales };
    });
    done.push({ label: monthLabel(y, month), streams: list.length, sales: res.sales, runId: res.runId, monthId: m.id });
  }
  revalidatePath('/admin');
  return NextResponse.json({ imported: done });
}

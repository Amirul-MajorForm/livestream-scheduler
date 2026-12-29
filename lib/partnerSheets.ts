import 'server-only';
import { one, query } from './db';
import { planPush, type Plan, type PlanStream } from './partnerSheetPlan';
import { sheetInfo, readTab, batchUpdate, writeCells, cellRef } from './googleSheets';

export interface PartnerSheet { id: number; name: string; spreadsheet_id: string; tab: string; brand: string; last_pushed_at: string | null; last_pushed_by: string; last_result: string }

/** The spreadsheet id from a Google Sheets link (or the id itself). */
export function spreadsheetIdFrom(x: string) {
  const m = x.match(/\/spreadsheets\/d\/([A-Za-z0-9_-]{20,})/); if (m) return m[1];
  return /^[A-Za-z0-9_-]{20,}$/.test(x.trim()) ? x.trim() : '';
}

export const loadPartnerSheets = () => query<PartnerSheet>('SELECT * FROM partner_sheets ORDER BY name, id');

/**
 * Pushes a brand's published schedule for a month into the partner's tab. Partner-entered columns
 * stay as they are; see planPush for the rules.
 */
export async function pushToPartner(ps: PartnerSheet, monthId: number): Promise<{ plan: Plan; tab: string; summary: string }> {
  const m = await one<{ year: number; month: number; published_run_id: number | null }>('SELECT year, month, published_run_id FROM months WHERE id = $1', [monthId]);
  if (!m?.published_run_id) throw new Error('This month has no published schedule yet.');
  const streams = await query<PlanStream & { status: string }>(`SELECT to_char(date, 'YYYY-MM-DD') AS date, start_min, end_min, host_name, period, platform, status
    FROM scheduled_streams WHERE run_id = $1 AND lower(trim(brand)) = lower(trim($2)) ORDER BY date, start_min`, [m.published_run_id, ps.brand]);

  const info = await sheetInfo(ps.spreadsheet_id);
  // Tab names often carry stray spaces or a trailing dash: match loosely.
  const loose = (t: string) => t.toLowerCase().replace(/[^a-z0-9]+/g, ' ').trim();
  const tab = info.tabs.find(t => t.title === ps.tab) || info.tabs.find(t => loose(t.title) === loose(ps.tab));
  if (!tab) throw new Error(`There’s no tab called “${ps.tab}” in “${info.title}”. Tabs: ${info.tabs.map(t => t.title).join(', ')}.`);

  const [values, formulas] = await Promise.all([readTab(ps.spreadsheet_id, tab.title, 'UNFORMATTED_VALUE'), readTab(ps.spreadsheet_id, tab.title, 'FORMULA')]);
  const plan = planPush({ values, formulas, year: m.year, month: m.month, brand: ps.brand, streams: streams.map(s => ({ ...s, cancelled: s.status === 'cancelled' })) });

  if (plan.appends.length) {
    const reqs: unknown[] = [];
    const needRows = plan.firstNewRow + plan.appends.length - tab.rows;
    if (needRows > 0) reqs.push({ appendDimension: { sheetId: tab.sheetId, dimension: 'ROWS', length: needRows } });
    if (plan.template != null) reqs.push({ copyPaste: {   // formats, checkboxes and formulas from the last row
      source: { sheetId: tab.sheetId, startRowIndex: plan.template, endRowIndex: plan.template + 1, startColumnIndex: 0, endColumnIndex: plan.width },
      destination: { sheetId: tab.sheetId, startRowIndex: plan.firstNewRow, endRowIndex: plan.firstNewRow + plan.appends.length, startColumnIndex: 0, endColumnIndex: plan.width },
      pasteType: 'PASTE_NORMAL' } });
    if (reqs.length) await batchUpdate(ps.spreadsheet_id, reqs);
  }
  const data: { range: string; values: unknown[][] }[] = plan.updates.map(u => ({ range: cellRef(tab.title, u.row, u.col), values: [[u.value]] }));
  plan.appends.forEach((row, i) => row.forEach((v, c) => { if (v !== null) data.push({ range: cellRef(tab.title, plan.firstNewRow + i, c), values: [[v]] }); }));
  if (data.length) await writeCells(ps.spreadsheet_id, data);

  const n = (k: number, w: string) => `${k} ${w}${k === 1 ? '' : 's'}`;
  const parts = [plan.added.length ? `added ${n(plan.added.length, 'stream')}` : '', plan.changed.length ? `updated ${n(plan.changed.length, 'stream')}` : ''].filter(Boolean);
  let summary = parts.length ? parts.join(', ') : 'already up to date';
  if (plan.extra.length) summary += `; ${n(plan.extra.length, 'row')} in the sheet ${plan.extra.length === 1 ? 'isn’t' : 'aren’t'} in our schedule (left as is)`;
  return { plan, tab: tab.title, summary };
}

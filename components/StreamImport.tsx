'use client';

import { useState } from 'react';
import { money } from '@/lib/earnings';

interface MonthSummary {
  key: string; year: number; month: number; started: boolean; label: string; streams: number; withSales: number; gmv: number; fees: number;
  published: { label: string; streams: number } | null;
}
interface Preview {
  sheet: string; months: MonthSummary[]; cancelled: number;
  problems: { row: number; reason: string }[]; unknownHosts: string[]; unknownBrands: string[];
}
interface SalesResult { updated: number; added: number; unchanged: number; blank: number; notInSchedule: string[]; changes: string[]; applied: boolean }
interface Done { label: string; streams: number; sales: number; runId: number; monthId: number }

/** Upload the Revenue / Master sheet, check what's in it month by month, then import the ticked months. */
export default function StreamImport() {
  const [file, setFile] = useState<File | null>(null);
  const [year, setYear] = useState('all');
  const thisYear = new Date().getFullYear();
  const [busy, setBusy] = useState<'' | 'preview' | 'import' | 'sales' | 'salesApply'>('');
  const [sales, setSales] = useState<SalesResult | null>(null);
  const [error, setError] = useState('');
  const [preview, setPreview] = useState<Preview | null>(null);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [done, setDone] = useState<Done[] | null>(null);

  async function send(mode: 'preview' | 'import' | 'sales' | 'salesApply') {
    if (!file) { setError('Choose the .xlsx file first'); return; }
    setBusy(mode); setError(''); if (mode !== 'salesApply') setSales(null);
    const fd = new FormData();
    fd.set('file', file); fd.set('year', year); fd.set('mode', mode === 'salesApply' ? 'sales' : mode);
    if (mode === 'salesApply') fd.set('apply', '1');
    if (mode === 'import') fd.set('months', [...picked].join(','));
    try {
      const res = await fetch('/api/import-streams', { method: 'POST', body: fd });
      const data = await res.json().catch(() => ({ error: 'The server didn’t answer properly. Try again.' }));
      if (!res.ok || data.error) { setError(data.error || 'Import failed'); return; }
      if (data.sales) { setSales(data.sales); setPreview(null); setDone(null); return; }
      if (mode === 'preview') {
        setPreview(data); setDone(null);
        // Ticked to start with: months that have begun and aren't published in the app yet.
        setPicked(new Set((data as Preview).months.filter(m => !m.published && m.started).map(m => m.key)));
      } else setDone(data.imported);
    } catch {
      setError('Couldn’t reach the server. Check your connection and try again.');
    } finally { setBusy(''); }
  }
  const toggle = (m: string) => setPicked(p => { const n = new Set(p); if (n.has(m)) n.delete(m); else n.add(m); return n; });
  const chosen = preview?.months.filter(m => picked.has(m.key)) || [];

  return (
    <div className="card">
      <h2 style={{ marginTop: 0 }}>Import streams and sales</h2>
      <p className="small muted">
        Upload the <strong>Master Availability Sheet</strong> as .xlsx (File &rarr; Download &rarr; Microsoft Excel): with <em>All years in the file</em> it brings in
        2025 (Availability 2025 tab) and 2026 (NEW Availability 2026 tab) together. The <strong>Revenue Sheet</strong> works too, but only has 2026. Each month you tick gets a new schedule version, <em>Imported from sheet</em>, which is published so hosts see their streams,
        and its GMV, payment status, rate version, tier and talent fee go into <em>Sales &amp; earnings</em>. Cancelled rows are left out.
        Earlier versions of a month are kept, so you can switch back by publishing one of them. Importing a month again replaces the sales that came from the sheet; streams that haven&rsquo;t happened yet come in without sales.
      </p>
      <div className="form-row">
        <label className="field">File<input type="file" accept=".xlsx" onChange={e => { setFile(e.target.files?.[0] || null); setPreview(null); setDone(null); setSales(null); }} /></label>
        <label className="field" style={{ flex: '0 0 190px' }}>Year
          <select value={year} onChange={e => { setYear(e.target.value); setPreview(null); setDone(null); setSales(null); }}>
            <option value="all">All years in the file</option>
            {[thisYear + 1, thisYear, thisYear - 1, thisYear - 2].map(y => <option key={y} value={y}>{y}</option>)}
          </select>
        </label>
        <div style={{ flex: '0 0 auto' }}><button type="button" className="primary" disabled={!file || !!busy} onClick={() => send('preview')}>{busy === 'preview' ? 'Reading…' : 'Check file'}</button></div>
        <div style={{ flex: '0 0 auto' }}><button type="button" disabled={!file || !!busy} onClick={() => send('sales')}
          title="Updates GMV, payment status and talent fees on streams already in the schedule. The schedule itself isn't changed.">{busy === 'sales' ? 'Reading…' : 'Update sales only'}</button></div>
      </div>
      {sales && (
        <div className="notice slim" style={{ marginTop: 12 }}>
          {sales.applied
            ? <strong>Sales updated: {sales.updated} changed, {sales.added} added.</strong>
            : <strong>{sales.updated + sales.added ? `${sales.updated + sales.added} stream${sales.updated + sales.added === 1 ? '' : 's'} will be updated` : 'Nothing to update'}: {sales.updated} changed, {sales.added} getting sales for the first time.</strong>}
          {' '}{sales.unchanged} already match{sales.blank ? `, ${sales.blank} rows have no sales yet (left alone)` : ''}.
          {sales.notInSchedule.length > 0 && <> {sales.notInSchedule.length} row{sales.notInSchedule.length === 1 ? ' isn’t' : 's aren’t'} in the app&rsquo;s schedule, so {sales.notInSchedule.length === 1 ? 'it was' : 'they were'} skipped (add the stream to the schedule, or use Import below).</>}
          {sales.changes.length > 0 && (
            <details style={{ marginTop: 8 }}><summary>{sales.applied ? 'What changed' : 'What will change'}{sales.updated + sales.added > sales.changes.length ? ` (first ${sales.changes.length})` : ''}</summary>
              <ul className="small">{sales.changes.map(c => <li key={c}>{c}</li>)}</ul></details>
          )}
          {sales.notInSchedule.length > 0 && (
            <details style={{ marginTop: 4 }}><summary>Rows not in the schedule</summary>
              <ul className="small">{sales.notInSchedule.slice(0, 200).map(c => <li key={c}>{c}</li>)}</ul></details>
          )}
          {!sales.applied && sales.updated + sales.added > 0 && (
            <div className="row-actions" style={{ marginTop: 8 }}>
              <button type="button" className="primary" disabled={!!busy} onClick={() => send('salesApply')}>
                {busy === 'salesApply' ? 'Updating…' : `Update ${sales.updated + sales.added} stream${sales.updated + sales.added === 1 ? '' : 's'}`}</button>
            </div>
          )}
        </div>
      )}
      {error && <div className="notice bad slim" style={{ marginTop: 12 }}>{error}</div>}

      {preview && !done && (
        <div style={{ marginTop: 14 }}>
          <p className="small" style={{ marginTop: 0 }}>
            Read <strong>{preview.sheet}</strong>: {preview.months.reduce((a, m) => a + m.streams, 0)} streams in {preview.months.length} months
            {preview.cancelled ? `, ${preview.cancelled} cancelled rows left out` : ''}.
          </p>
          <div className="table-wrap">
            <table className="compact">
              <thead>
                <tr><th className="cb"></th><th>Month</th><th className="num">Streams</th><th className="num">With sales</th><th className="num">GMV</th><th className="num" data-tip="Talent fees as the sheet shows them. Streams that haven't happened yet are imported without sales, so their base-only fees aren't brought in.">Fees in sheet</th><th>In the app now</th></tr>
              </thead>
              <tbody>
                {preview.months.map(m => (
                  <tr key={m.key}>
                    <td className="cb"><input type="checkbox" checked={picked.has(m.key)} onChange={() => toggle(m.key)} aria-label={'Import ' + m.label} /></td>
                    <td><strong>{m.label}</strong></td>
                    <td className="num">{m.streams}</td><td className="num">{m.withSales}</td>
                    <td className="num">{money(m.gmv)}</td><td className="num">{money(m.fees)}</td>
                    <td>{m.published
                      ? <span className="badge warn" data-tip={`This month already has a published schedule (${m.published.label}, ${m.published.streams} streams). Importing publishes the sheet's streams instead; the current version is kept and can be re-published.`}>Published: {m.published.label} ({m.published.streams})</span>
                      : <span className="small muted">Nothing published</span>}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          {(preview.unknownHosts.length > 0 || preview.unknownBrands.length > 0) && (
            <div className="notice info slim">
              {preview.unknownHosts.length > 0 && <div><strong>Hosts not in the app</strong> (kept as written, not linked to a host login): {preview.unknownHosts.map(h => '\u201c' + h + '\u201d').join(', ')}. Rows with two hosts stay as one stream.</div>}
              {preview.unknownBrands.length > 0 && <div><strong>Brands not in the app</strong> (kept as written): {preview.unknownBrands.join(', ')}.</div>}
            </div>
          )}
          {preview.problems.length > 0 && (
            <details className="small" style={{ marginBottom: 10 }}>
              <summary>{preview.problems.length} row{preview.problems.length === 1 ? '' : 's'} can&rsquo;t be imported</summary>
              <ul>{preview.problems.slice(0, 50).map(p => <li key={p.row}>Row {p.row}: {p.reason}</li>)}</ul>
            </details>
          )}
          <div className="row-actions">
            <button type="button" className="primary" disabled={!chosen.length || !!busy}
              onClick={() => {
                const replacing = chosen.filter(m => m.published);
                if (replacing.length && !confirm(`${replacing.map(m => m.label).join(', ')} already ${replacing.length === 1 ? 'has' : 'have'} a published schedule. Publish the sheet's streams instead? (The current versions are kept.)`)) return;
                send('import');
              }}>
              {busy === 'import' ? 'Importing…' : `Import ${chosen.length} month${chosen.length === 1 ? '' : 's'} (${chosen.reduce((a, m) => a + m.streams, 0)} streams)`}
            </button>
            <span className="small muted">Months already published in the app, and months that haven&rsquo;t started, are unticked; tick them to include them.</span>
          </div>
        </div>
      )}

      {done && (
        <div className="notice ok" style={{ marginTop: 14 }}>
          <strong>Imported.</strong>
          <ul style={{ margin: '6px 0 0', paddingLeft: 18 }}>
            {done.map(d => (
              <li key={d.monthId}>{d.label}: {d.streams} streams, {d.sales} with sales.{' '}
                <a href={`/admin/months/${d.monthId}?tab=sales`}>Sales &amp; earnings</a> &middot; <a href={`/admin/runs/${d.runId}`}>Schedule</a></li>
            ))}
          </ul>
        </div>
      )}
    </div>
  );
}

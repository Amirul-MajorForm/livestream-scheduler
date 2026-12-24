'use client';

import { useRef, useState, useTransition } from 'react';
import { importRates, previewRatesImport } from '@/app/admin/actions';

type Preview = Awaited<ReturnType<typeof previewRatesImport>>;

/** Upload the Master Availability Sheet, see what would change, then import. */
export default function RatesImportForm() {
  const form = useRef<HTMLFormElement>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [pending, start] = useTransition();
  const [mode, setMode] = useState('replace');

  const check = () => start(async () => {
    if (!form.current) return;
    setPreview(await previewRatesImport(new FormData(form.current)));
  });
  const list = (title: string, items: string[], cls = '') => items.length > 0 && (
    <details className={'rates-diff ' + cls} open={items.length <= 12}>
      <summary><strong>{items.length}</strong> {title}</summary>
      <ul className="small">{items.map((x, i) => <li key={i}>{x}</li>)}</ul>
    </details>
  );

  return (
    <form ref={form} action={importRates} className="card">
      <h2 style={{ marginTop: 0 }}>Import from the Master Availability Sheet</h2>
      <p className="small muted">
        In Google Sheets: <em>File &rarr; Download &rarr; Microsoft Excel (.xlsx)</em>, then upload it here. The app reads the talent rates tab
        (the newest one named like <strong>150726_Reference</strong>, using its Talent Base and Talent Comms) and the <strong>Version</strong> tab (from when each version applies).
        Versions not listed in the Version tab come in switched off.
      </p>
      <input type="file" name="file" accept=".xlsx" required onChange={() => setPreview(null)} />
      <div className="form-row" style={{ marginTop: 10 }}>
        <label className="field">Existing rates
          <select name="mode" value={mode} onChange={e => setMode(e.target.value)}>
            <option value="replace">Replace rates for the brands in the sheet</option><option value="add">Keep them and add these</option>
          </select>
        </label>
        <div className="inline">
          <button type="button" onClick={check} disabled={pending}>{pending ? 'Reading…' : 'Preview changes'}</button>
          <button className="primary" type="submit" disabled={!preview?.ok}>Import rates</button>
        </div>
      </div>
      {!preview && <p className="small muted" style={{ marginBottom: 0 }}>Preview first to see exactly which rates change.</p>}
      {preview && !preview.ok && <p className="flash bad">{preview.error}</p>}
      {preview?.ok && (
        <div style={{ marginTop: 10 }}>
          <p style={{ margin: '0 0 6px' }}>
            Read <strong>{preview.rows}</strong> rate rows from <strong>{preview.tab}</strong>.
            {' '}{preview.changed.length + preview.added.length + (mode === 'replace' ? preview.dropped.length : 0) === 0 ? 'Nothing would change.' : `${preview.same} stay the same.`}
          </p>
          {list('would change', preview.changed)}
          {list('new', preview.added)}
          {mode === 'replace' && list('would be removed (brand is in the sheet, this rate isn’t)', preview.dropped, 'bad')}
          {mode === 'replace' && <p className="small muted" style={{ margin: '4px 0 0' }}>Brands with no talent rates in the sheet (e.g. creator accounts) keep their current rates.</p>}
          {list('switched off (not in the Version tab)', preview.inactive)}
          {list('rows skipped (no amounts)', preview.skipped)}
        </div>
      )}
    </form>
  );
}

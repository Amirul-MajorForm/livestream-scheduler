'use client';

import { useMemo, useState } from 'react';
import MultiFilter from './MultiFilter';
import BrandPill from './BrandPill';

export interface ClientRateRow {
  id: number; brand: string; label: string; period: string; stream_type: string; method: string; tier: string;
  gmv_min: number | null; gmv_max: number | null;
  charged: { base: number; comms: number; tt: number; sp: number };
  talent: { base: number; comms: number; tt: number; sp: number } | null;
}

const TYPE: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', dual: 'Both' };
const pct = (x: number) => `${+(x * 100).toFixed(2)}%`;
const usd = (x: number) => `$${+x.toFixed(2)}`;
const amount = (split: boolean, r: { base: number; comms: number; tt: number; sp: number }) =>
  split ? `TikTok ${pct(r.tt)} · Shopee ${pct(r.sp)}` : `${usd(r.base)}/h + ${pct(r.comms)}`;

/** Read-only view of the imported client rates, with the talent rate and the agency's share beside each. */
export default function ClientRatesTable({ rows, colors }: { rows: ClientRateRow[]; colors: Record<string, string> }) {
  const [brands, setBrands] = useState<string[]>([]);
  const [versions, setVersions] = useState<string[]>([]);
  const brandOpts = useMemo(() => [...new Set(rows.map(r => r.brand))].map(b => ({ value: b, label: b })), [rows]);
  const versionOpts = useMemo(() => [...new Set(rows.map(r => r.label))].sort().map(v => ({ value: v, label: v })), [rows]);
  const shown = rows.filter(r => (!brands.length || brands.includes(r.brand)) && (!versions.length || versions.includes(r.label)));
  return (
    <>
      <div className="inline" style={{ gap: 8, flexWrap: 'wrap', margin: '8px 0' }}>
        <MultiFilter label="Filter by brand" allLabel="All brands" noun="brands" options={brandOpts} value={brands} onChange={setBrands} />
        <MultiFilter label="Filter by version" allLabel="All versions" noun="versions" keepOrder options={versionOpts} value={versions} onChange={setVersions} />
        <span className="small muted">{shown.length} of {rows.length} rows</span>
      </div>
      <div className="table-wrap" style={{ maxHeight: 520, overflow: 'auto' }}>
        <table className="compact">
          <thead><tr>
            <th>Brand</th><th>Version</th><th>Period</th><th>Platform</th><th>Tier</th><th>GMV / h</th>
            <th>Charged to client</th><th>Talent</th><th>Agency</th>
          </tr></thead>
          <tbody>
            {shown.map(r => {
              const split = r.method === 'split', t = r.talent;
              const agency = t ? { base: r.charged.base - t.base, comms: r.charged.comms - t.comms, tt: r.charged.tt - t.tt, sp: r.charged.sp - t.sp } : null;
              return (
                <tr key={r.id}>
                  <td className="nw"><BrandPill brand={r.brand} color={colors[r.brand]} /></td>
                  <td className="nw small">{r.label}</td>
                  <td>{r.period}</td>
                  <td>{TYPE[r.stream_type] ?? r.stream_type}</td>
                  <td className="nw">{r.tier || <span className="muted">—</span>}</td>
                  <td className="nw small">{r.gmv_min == null && r.gmv_max == null ? <span className="muted">—</span> : `${r.gmv_min ?? 0}–${r.gmv_max ?? '∞'}`}</td>
                  <td className="nw"><strong>{amount(split, r.charged)}</strong></td>
                  <td className="nw">{t ? amount(split, t) : <span className="muted tip" data-tip="No matching row on Payment rates (same brand, version, period, platform and tier). Creator brands usually have none.">No talent rate</span>}</td>
                  <td className="nw">{agency ? amount(split, agency) : <span className="muted">—</span>}</td>
                </tr>
              );
            })}
            {!shown.length && <tr><td colSpan={9} className="muted">No client rates match.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  );
}

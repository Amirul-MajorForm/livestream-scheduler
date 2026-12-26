import { requireHost } from '@/lib/auth';
import { one, query } from '@/lib/db';
import { loadRates } from '@/lib/rates';
import { money, pctLabel, splitHosts, type Rate } from '@/lib/earnings';
import { HOST_LINKS } from '@/lib/hostNav';
import { loadBrandColors } from '@/lib/brandPalette';
import { fmtDate } from '@/lib/format';
import AppShell from '@/components/AppShell';
import BrandPill from '@/components/BrandPill';

export const dynamic = 'force-dynamic';

const PLATFORM: Record<string, string> = { tiktok: 'TikTok', shopee: 'Shopee', dual: 'TikTok & Shopee (both at once)', any: 'Any' };
const PERIOD: Record<string, string> = { All: 'BAU & Mega', BAU: 'BAU', Mega: 'Mega' };

/** A rate in words, as the host is paid it (after any agency share). */
function rateText(r: Rate) {
  const k = 1 - (r.agency_comms || 0);
  if (r.method === 'split') {
    return [r.tiktok_comms ? `${pctLabel(r.tiktok_comms * k)} of TikTok GMV` : '', r.shopee_comms ? `${pctLabel(r.shopee_comms * k)} of Shopee GMV` : ''].filter(Boolean).join(' + ') || '—';
  }
  return [r.base_per_hour ? `${money(r.base_per_hour * k)} per hour` : '', r.total_comms ? `${pctLabel(r.total_comms * k)} of GMV` : ''].filter(Boolean).join(' + ') || '—';
}
const band = (r: Rate) => r.gmv_min == null && r.gmv_max == null ? ''
  : r.gmv_max == null ? `GMV/h ${money(Number(r.gmv_min))}+` : `GMV/h ${r.gmv_min == null ? '$0' : money(Number(r.gmv_min))} – ${money(Number(r.gmv_max))}`;

/**
 * The host's talent rates for each brand they stream for (from the last 12 months and upcoming schedules):
 * the rates in force today, or the latest ones if none are. Only their own pay, nothing the client is charged.
 */
export default async function HostRates() {
  const user = await requireHost();
  const host = await one<{ id: number; name: string }>('SELECT id, name FROM hosts WHERE id = $1', [user.hostId]);
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const since = new Date(Date.now() - 365 * 86400000).toISOString().slice(0, 10);
  const rows = host ? await query<{ brand: string; host_id: number | null; host_name: string }>(`SELECT DISTINCT s.brand, s.host_id, s.host_name
    FROM scheduled_streams s JOIN months m ON m.published_run_id = s.run_id WHERE s.date >= $1 AND s.status <> 'cancelled'`, [since]) : [];
  const me = (host?.name || '').trim().toLowerCase();
  const brands = [...new Set(rows.filter(r => r.host_id === host?.id || splitHosts(r.host_name).some(h => h.toLowerCase() === me)).map(r => r.brand))]
    .sort((a, b) => a.localeCompare(b, undefined, { sensitivity: 'base' }));
  const all = (await loadRates()).filter(r => r.active);
  const colors = await loadBrandColors(brands);

  const cards = brands.map(brand => {
    const own = all.filter(r => r.brand.trim().toLowerCase() === brand.toLowerCase());
    const live = own.filter(r => (!r.valid_from || r.valid_from <= today) && (!r.valid_to || r.valid_to >= today) && (r.valid_from || r.valid_to));
    let shown = live;
    if (!shown.length) {   // none in force today: the most recent ones
      const latest = own.filter(r => r.valid_from || r.valid_to).map(r => r.valid_to || r.valid_from || '').sort().pop();
      shown = latest ? own.filter(r => (r.valid_to || r.valid_from) === latest) : [];
    }
    const order = (r: Rate) => [['BAU', 'All', 'Mega'].indexOf(r.period), ['tiktok', 'shopee', 'dual', 'any'].indexOf(r.stream_type), r.gmv_min ?? -1] as number[];
    shown = [...shown].sort((a, b) => { const x = order(a), y = order(b); return x[0] - y[0] || x[1] - y[1] || x[2] - y[2]; });
    return { brand, rates: shown, current: live.length > 0 };
  });

  return (
    <AppShell user={user} links={HOST_LINKS}>
      <div className="page-head" style={{ marginBottom: 8 }}>
        <div>
          <h1>My rates</h1>
          <p className="muted" style={{ margin: 0 }}>What you&rsquo;re paid per livestream for each brand you stream for. Hover over your earnings on any stream to see how its fee was worked out.</p>
        </div>
      </div>
      <div className="confidential-note" role="note">
        <strong>Confidential.</strong> These rates are for you only. Please don&rsquo;t share them with anyone outside MajorForm, or with other MajorForm hosts.
      </div>
      {!brands.length && <div className="card"><p style={{ margin: 0 }} className="muted">No brands yet: your rates show here once you&rsquo;re on a published schedule.</p></div>}
      <div className="rate-cards">
        {cards.map(c => (
          <details key={c.brand} className="card rate-card" open>
            <summary className="rate-card-head">
              <span className="rc-caret" aria-hidden="true" />
              <BrandPill brand={c.brand} color={colors[c.brand]} />
              {c.rates.length > 0 && <span className="small muted">
                {[...new Set(c.rates.map(r => r.label))].join(', ')}
                {c.rates[0].valid_from || c.rates[0].valid_to ? ` · ${c.rates[0].valid_from ? fmtDate(c.rates[0].valid_from) : ''} to ${c.rates[0].valid_to ? fmtDate(c.rates[0].valid_to) : 'no end date'}` : ''}
                {!c.current && ' (latest rates)'}
              </span>}
            </summary>
            {c.rates.length ? (
              <table className="compact">
                <thead><tr><th>Period</th><th>Platform</th>{c.rates.some(r => r.tier) && <th>Tier</th>}<th>You earn</th></tr></thead>
                <tbody>
                  {c.rates.map(r => (
                    <tr key={r.id}>
                      <td>{PERIOD[r.period] ?? r.period}</td>
                      <td>{PLATFORM[r.stream_type] ?? r.stream_type}</td>
                      {c.rates.some(x => x.tier) && <td className="nw">{r.tier ? <><strong>{r.tier}</strong> <span className="small muted">{band(r)}</span></> : '—'}</td>}
                      <td><strong>{rateText(r)}</strong></td>
                    </tr>
                  ))}
                </tbody>
              </table>
            ) : <p className="small muted" style={{ margin: 0 }}>No rate set up yet. Ask the team if you&rsquo;re unsure what you&rsquo;re paid for {c.brand}.</p>}
          </details>
        ))}
      </div>
      {brands.length > 0 && (
        <div className="card small muted">
          <p style={{ marginTop: 0 }}><strong>How a fee is worked out.</strong> Per-hour rates are multiplied by the stream&rsquo;s length, and the commission is a share of the stream&rsquo;s sales (GMV).</p>
          <p>Where a brand has tiers, the tier is set by the stream&rsquo;s GMV per hour. On a stream run on TikTok and Shopee at once, that&rsquo;s per platform-hour.</p>
          <p style={{ marginBottom: 0 }}>If you share a stream with another host, you each get an equal share of its fee. Sometimes a fee is agreed for a single stream instead; your earnings show it as an agreed fee.</p>
        </div>
      )}
    </AppShell>
  );
}

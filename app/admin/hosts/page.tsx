import { query } from '@/lib/db';
import { monthLabel } from '@/lib/data';
import { todaySG } from '@/lib/availabilityAccess';
import { pct } from '@/lib/format';
import Flash from '@/components/Flash';
import HostMatrix from '@/components/HostMatrix';
import { readSort, sortRows } from '@/components/SortHeader';
import { createHost, importHostContacts } from '../actions';

export default async function HostsPage({ searchParams }: { searchParams: Promise<{ ok?: string; bad?: string; sort?: string; dir?: string; view?: string }> }) {
  const sp = await searchParams;
  const [hostRows, brands, prefs, users, rooms, monthTotals] = await Promise.all([
    query('SELECT * FROM hosts ORDER BY active DESC, name'),
    query('SELECT id, name FROM brands ORDER BY sort_order, name'),
    query('SELECT host_id, brand_id, level FROM host_brand_prefs'),
    query("SELECT host_id, email FROM users WHERE role = 'host'"),
    query('SELECT name, status FROM rooms ORDER BY sort_order, id'),
    query(`SELECT m.id, m.year, m.month, coalesce(sum(c.qty), 0)::int AS total FROM months m LEFT JOIN commitments c ON c.month_id = m.id
      WHERE m.year * 12 + m.month >= $1 GROUP BY m.id ORDER BY m.year, m.month`, [(() => { const [y, mo] = todaySG().split('-').map(Number); return y * 12 + mo - 1; })()]),
  ]);
  const login = new Map(users.map(u => [u.host_id, u.email]));
  const { sort, dir } = readSort(sp, ['host', 'status', 'login', 'max', 'pct'], 'host');
  const keyFn: Record<string, (h: any) => string | number> = {
    host: h => (h.active ? '0' : '1') + h.name.toLowerCase(),
    status: h => (h.active ? '0' : '1') + h.name.toLowerCase(),
    login: h => login.get(h.id) ?? '',
    max: h => h.max_streams_month ?? -1, pct: h => h.max_brand_pct ?? -1,
  };
  const hosts = sortRows(hostRows, keyFn[sort], dir);

  return (
    <>
      <div className="page-head">
        <div>
          <h1>Hosts</h1>
          <p className="muted">
            Switch between <strong>Brands</strong>, <strong>Rooms</strong> and <strong>Max commitment</strong> above the grid. In Brands, set a cell to <strong>P</strong> (Preferred), <strong>R</strong> (Regular) or <strong>&ndash;</strong> (Excluded, never scheduled).
            In Rooms, click a cell to allow (<strong>&#10003;</strong>) or block (<strong>&ndash;</strong>) that room for the host.
            In Max commitment, edit each host&rsquo;s monthly stream cap and max share of one brand. Then press <strong>Save</strong>. Changed cells are outlined until saved. Click a name for caps, platforms and login.
          </p>
        </div>
        <form action={createHost} className="inline">
          <input name="name" placeholder="New host name" required />
          <button className="primary" type="submit">Add host</button>
        </form>
      </div>
      <Flash sp={sp} />
      {(() => {
        const inviteEmail = (h: any) => login.get(h.id) || h.email;
        const missing = hostRows.filter(h => h.active && !inviteEmail(h)).map(h => h.name);
        return (
          <details className="card" open={missing.length > 0 && missing.length === hostRows.filter(h => h.active).length ? true : undefined}>
            <summary>
              <strong>Contact details for calendar invites</strong>{' '}<span className="small muted">(sent to each host&rsquo;s login email)</span>{' '}
              <span className="small muted">{hostRows.filter(h => h.active && inviteEmail(h)).length} of {hostRows.filter(h => h.active).length} active hosts can get invites
                {missing.length ? <> &middot; missing: {missing.join(', ')}</> : null}</span>
            </summary>
            <form action={importHostContacts} className="form-row" style={{ marginTop: 10 }}>
              <p className="small muted" style={{ margin: 0, flexBasis: '100%' }}>
                Upload the Master Availability Sheet (.xlsx: <em>File &rarr; Download &rarr; Microsoft Excel</em>). The app reads the <strong>Emails for GCal</strong> tab
                (Talent, Email, Contact No.) and fills each host&rsquo;s phone, plus a calendar email for hosts without a login. Hosts with a login always get invites at their login email. Blank cells don&rsquo;t wipe what&rsquo;s saved.
              </p>
              <input type="file" name="file" accept=".xlsx" required />
              <div><button className="primary" type="submit">Import contacts</button></div>
            </form>
          </details>
        );
      })()}
      <HostMatrix
        sort={sort} dir={dir} view={sp.view === 'rooms' ? 'rooms' : sp.view === 'caps' ? 'caps' : 'brands'}
        months={monthTotals.map(x => ({ id: x.id, label: monthLabel(x.year, x.month), total: x.total }))}
        rooms={rooms.map(r => ({ name: r.name, status: r.status }))}
        brands={brands.map(b => ({ id: b.id, name: b.name }))}
        prefs={Object.fromEntries(prefs.map(p => [p.host_id + '|' + p.brand_id, p.level]))}
        hosts={hosts.map(h => ({
          id: h.id, name: h.name, active: h.active,
          rooms: h.allowed_rooms && h.allowed_rooms.length ? rooms.filter(r => h.allowed_rooms.some((a: string) => a.toLowerCase() === r.name.toLowerCase())).map(r => r.name) : rooms.map(r => r.name), login: login.get(h.id) ?? null,
          maxStreams: h.max_streams_month, maxBrandPct: pct(h.max_brand_pct), platforms: h.platforms,
          needsSetup: h.max_streams_month == null || !h.max_brand_pct || !h.platforms,
        }))}
      />
    </>
  );
}

import { gcalConfigured, gcalSender, calendarId } from '@/lib/googleCalendar';
import { invitesElsewhere } from '@/lib/hostInvites';
import { query } from '@/lib/db';
import { requireAdmin } from '@/lib/auth';
import Flash from '@/components/Flash';
import ConfirmButton from '@/components/ConfirmButton';
import { addBrand, renameBrand, deleteBrand, addRoom, updateRoom, renameRoom, deleteRoom, addDevice, renameDevice, deleteDevice, addAdmin, deleteAdmin, renameAdmin, testCalendarConnection, moveInvitesAction, saveStatusEditors, resetCalendarLink } from '../actions';
import { headers } from 'next/headers';
import { calendarToken, CALENDAR_DAYS_BACK } from '@/lib/teamCalendar';
import CopyField from '@/components/CopyField';
import { statusEditors } from '@/lib/streamLog';
import { loadPartnerSheets } from '@/lib/partnerSheets';
import { sheetsAccount, sheetsConfigured } from '@/lib/googleSheets';
import { savePartnerSheet, deletePartnerSheet } from '../actions';

export default async function SettingsPage({ searchParams }: { searchParams: Promise<{ ok?: string; bad?: string }> }) {
  const sp = await searchParams;
  const me = await requireAdmin();
  const [brands, rooms, admins, editors, devices] = await Promise.all([
    query('SELECT * FROM brands ORDER BY sort_order, name'),
    query('SELECT * FROM rooms ORDER BY sort_order, id'),
    query("SELECT id, email, name FROM users WHERE role = 'admin' ORDER BY email"),
    statusEditors(),
    query('SELECT id, name, kind FROM devices ORDER BY kind, sort_order, name'),
  ]);
  const partners = await loadPartnerSheets();
  const canEditList = editors.includes(me.email.toLowerCase());
  const h = await headers();
  const elsewhere = gcalConfigured() ? await invitesElsewhere() : 0;
  const origin = `${h.get('x-forwarded-proto') || 'https'}://${h.get('x-forwarded-host') || h.get('host')}`;
  const calUrl = `${origin}/cal/team-${await calendarToken()}.ics`;
  return (
    <>
      <h1>Brands, rooms &amp; team</h1>
      <Flash sp={sp} />
      <div className="card" id="calendar" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Team calendar</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          A calendar the team can subscribe to: every <strong>confirmed</strong> stream in each month&rsquo;s <strong>published</strong> schedule
          (what hosts see), from {CALENDAR_DAYS_BACK} days ago onwards. Each event shows the brand, host, platform, room, admin and comments.
          New confirmations, edits and removals flow through by themselves.
        </p>
        <CopyField value={calUrl} label="Team calendar link" />
        <ul className="small" style={{ margin: '10px 0 0', paddingLeft: 18 }}>
          <li><strong>Google Calendar</strong> (on a computer): Other calendars <em>+</em> &rarr; <em>From URL</em> &rarr; paste the link &rarr; <em>Add calendar</em>. Google refreshes it every few hours (up to about a day), so very recent changes may show late.</li>
          <li><strong>Apple Calendar</strong>: File &rarr; <em>New Calendar Subscription</em> &rarr; paste the link; set Auto-refresh to every hour. On iPhone: Settings &rarr; Calendar &rarr; Accounts &rarr; Add Subscribed Calendar.</li>
          <li><strong>Outlook</strong>: Add calendar &rarr; <em>Subscribe from web</em> &rarr; paste the link.</li>
        </ul>
        <p className="small muted">Anyone with the link can see the schedule, so only share it with the team. If it gets out, make a new one (the old link stops working).</p>
        <form action={resetCalendarLink}>
          <ConfirmButton className="link danger" message="Make a new calendar link? The current link stops working and everyone will need to subscribe again.">Make a new link</ConfirmButton>
        </form>
      </div>
      <div className="card" id="partner-sheets" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Partner sheets</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Google Sheets where a partner (e.g. ClickAsia) keeps a brand&rsquo;s schedule. Once a month is published, its Schedule tab has a button to push that brand&rsquo;s streams into the tab:
          new streams are added at the bottom and changed ones updated (date, day, times, talent, period, platform). The partner&rsquo;s own columns (notes, status, GMV, ticks) are never touched, and nothing is deleted.
        </p>
        {sheetsConfigured()
          ? <p className="small">Share each sheet with <strong>{sheetsAccount()}</strong> as Editor. The Google Sheets API also needs to be on for the app&rsquo;s Google Cloud project.</p>
          : <div className="notice warn">Google isn&rsquo;t set up on this server (GOOGLE_SERVICE_ACCOUNT_JSON), so pushes won&rsquo;t work yet.</div>}
        {partners.length > 0 && (
          <div className="table-wrap"><table className="compact">
            <thead><tr><th>Name</th><th>Brand</th><th>Sheet</th><th>Tab</th><th>Last push</th><th /></tr></thead>
            <tbody>
              {partners.map(p => (
                <tr key={p.id}>
                  <td>{p.name}</td><td>{p.brand}</td>
                  <td><a href={`https://docs.google.com/spreadsheets/d/${p.spreadsheet_id}/edit`} target="_blank" rel="noreferrer">Open sheet</a></td>
                  <td>{p.tab}</td>
                  <td className="small">{p.last_pushed_at ? <>{new Date(p.last_pushed_at).toLocaleString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })} &middot; {p.last_result}</> : <span className="muted">Not yet</span>}</td>
                  <td><form action={deletePartnerSheet}><input type="hidden" name="id" value={p.id} />
                    <ConfirmButton className="link danger" message={`Stop pushing to ${p.name}? The sheet itself isn't changed.`}>Remove</ConfirmButton></form></td>
                </tr>
              ))}
            </tbody>
          </table></div>
        )}
        <form action={savePartnerSheet} className="form-row" style={{ marginTop: 10 }}>
          <label className="field">Name<input name="name" placeholder="e.g. ClickAsia Sebamed" required /></label>
          <label className="field">Brand<select name="brand" required>{brands.map(b => <option key={b.id} value={b.name}>{b.name}</option>)}</select></label>
          <label className="field" style={{ minWidth: 320 }}>Google Sheet link<input name="url" placeholder="https://docs.google.com/spreadsheets/d/..." required /></label>
          <label className="field">Tab<input name="tab" placeholder="e.g. Sebamed Schedule" required /></label>
          <button type="submit">Add partner sheet</button>
        </form>
      </div>

      <div className="card" id="invites" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Host calendar invites</h2>
        <p className="small muted" style={{ marginTop: 0 }}>
          Each host gets a Google Calendar invite from <strong>{gcalSender()}</strong> for every confirmed stream in the published schedule,
          plus an update when it changes and a cancellation if it&rsquo;s dropped. You send them with <em>Send invites</em> on the published version.
          Invites go to each host&rsquo;s login email.
        </p>
        <p className="small" style={{ marginTop: 0 }}>
          Invites go on the calendar <strong>{calendarId() === 'primary' ? `${gcalSender()} (its own calendar)` : calendarId()}</strong>
          {calendarId() === 'primary'
            ? <>. To use a shared team calendar (e.g. Livestream 2.0), set <code>GCAL_CALENDAR_ID</code> on Railway to its Calendar ID and give {gcalSender()} &ldquo;Make changes to events&rdquo; on it.</>
            : <>, so anyone subscribed to it sees every stream as soon as invites are sent.</>}
        </p>
        {gcalConfigured() && elsewhere > 0 && (
          <form action={moveInvitesAction} className="inline" style={{ marginBottom: 10, flexWrap: 'wrap' }}>
            <span className="badge warn">{elsewhere} invite{elsewhere === 1 ? '' : 's'} on another calendar</span>
            <span className="small muted">Sent before the calendar changed. Moving keeps each host&rsquo;s invite and sends no emails.</span>
            <button type="submit" className="primary">Move them to this calendar</button>
          </form>
        )}
        {gcalConfigured()
          ? <form action={testCalendarConnection} className="inline"><span className="badge ok">Set up</span><button type="submit">Test connection</button></form>
          : <p className="small" style={{ margin: 0 }}><span className="badge warn">Not set up</span> Your Google Workspace admin needs to create the connection (see the setup steps), then add the key to the app on Railway.</p>}
      </div>
      <div className="grid2" style={{ marginTop: 16 }}>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Rooms</h2>
          <p className="small muted">
            Edit a name and click Rename to change it everywhere (all months, versions, pre-planned streams and hosts&rsquo; rooms).
            The order is the scheduler&rsquo;s room preference. &ldquo;Last resort&rdquo; rooms are used only when others are full; &ldquo;unavailable&rdquo; rooms are never used.
          </p>
          <ul className="room-list">
            {rooms.map(r => (
              <li key={r.id}>
                <form action={renameRoom} className="inline room-rename">
                  <input type="hidden" name="id" value={r.id} />
                  <input name="name" defaultValue={r.name} aria-label={`Name of ${r.name}`} required maxLength={60} />
                  <button type="submit" className="link">Rename</button>
                </form>
                <div className="room-controls">
                  <form action={updateRoom} className="inline">
                    <input type="hidden" name="id" value={r.id} />
                    <select name="status" defaultValue={r.status} aria-label="Status">
                      <option value="available">Available</option>
                      <option value="last resort">Last resort</option>
                      <option value="unavailable">Unavailable</option>
                    </select>
                    <label className="small muted room-order">Order <input name="sort_order" type="number" defaultValue={r.sort_order} aria-label="Order" /></label>
                    <button type="submit">Save</button>
                  </form>
                  <form action={deleteRoom}>
                    <input type="hidden" name="id" value={r.id} />
                    <ConfirmButton className="link danger" message={`Delete ${r.name}?`}>Delete</ConfirmButton>
                  </form>
                </div>
              </li>
            ))}
          </ul>
          <form action={addRoom} className="inline" style={{ marginTop: 12 }}>
            <input name="name" placeholder="New room" required /><button type="submit">Add room</button>
          </form>
        </div>

        <div className="card" id="devices">
          <h2 style={{ marginTop: 0 }}>Devices</h2>
          <p className="small muted">
            The phones and computers used to run streams. Pick them in the Phone and Computer columns of a schedule.
            Renaming updates every stream that uses the device. The schedule flags a clash when one device is on two streams at the same time.
          </p>
          {(['phone', 'computer'] as const).map(kind => (
            <div key={kind}>
              <h3>{kind === 'phone' ? 'Phones' : 'Computers'}</h3>
              <ul className="room-list">
                {devices.filter(d => d.kind === kind).map(d => (
                  <li key={d.id}>
                    <form action={renameDevice} className="inline room-rename">
                      <input type="hidden" name="id" value={d.id} />
                      <input name="name" defaultValue={d.name} aria-label={`Name of ${d.name}`} required maxLength={60} />
                      <button type="submit" className="link">Rename</button>
                    </form>
                    <form action={deleteDevice}>
                      <input type="hidden" name="id" value={d.id} />
                      <ConfirmButton className="link danger" message={`Remove ${d.name} from the list? Streams that already use it keep the name.`}>Delete</ConfirmButton>
                    </form>
                  </li>
                ))}
                {!devices.some(d => d.kind === kind) && <li className="small muted">None yet.</li>}
              </ul>
            </div>
          ))}
          <form action={addDevice} className="inline" style={{ marginTop: 12 }}>
            <input name="name" placeholder="e.g. iPhone 1 or MacBook A" required maxLength={60} />
            <select name="kind" defaultValue="phone" aria-label="Device type"><option value="phone">Phone</option><option value="computer">Computer</option></select>
            <button type="submit">Add device</button>
          </form>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Brands</h2>
          <p className="small muted">After adding a brand, set which hosts can stream it on each host&rsquo;s page (new brands start as Excluded). Renaming a brand updates it everywhere: every month and version, sales, rates and planning rules, with comments and invites kept.</p>
          <table>
            <tbody>
              {brands.map(b => (
                <tr key={b.id}>
                  <td>
                    <form action={renameBrand} className="inline">
                      <input type="hidden" name="id" value={b.id} />
                      <input name="name" defaultValue={b.name} aria-label="Brand name" />
                      <button type="submit">Rename</button>
                    </form>
                  </td>
                  <td>
                    <form action={deleteBrand}>
                      <input type="hidden" name="id" value={b.id} />
                      <ConfirmButton className="link danger" message={`Delete ${b.name}? This removes its commitments and pre-planned streams in every month.`}>Delete</ConfirmButton>
                    </form>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={addBrand} className="inline" style={{ marginTop: 12 }}>
            <input name="name" placeholder="New brand" required /><button type="submit">Add brand</button>
          </form>
        </div>

        <div className="card">
          <h2 style={{ marginTop: 0 }}>Ops team</h2>
          <p className="small muted">Ops accounts can manage everything. Host logins are set on each host&rsquo;s page.</p>
          <table>
            <tbody>
              {admins.map(a => (
                <tr key={a.id}>
                  <td>
                    <form action={renameAdmin} className="inline admin-name">
                      <input type="hidden" name="id" value={a.id} />
                      <input name="name" defaultValue={a.name || ''} placeholder="Name" aria-label={`Name for ${a.email}`} maxLength={60} />
                      <button type="submit" className="link small">Save</button>
                    </form>
                    <div className="small muted">{a.email}</div>
                  </td>
                  <td>
                    {a.id !== me.id && (
                      <form action={deleteAdmin}>
                        <input type="hidden" name="id" value={a.id} />
                        <ConfirmButton className="link danger" message={`Remove ${a.email}?`}>Remove</ConfirmButton>
                      </form>
                    )}
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <form action={addAdmin} className="form-row" style={{ marginTop: 12 }}>
            <label className="field">Name<input name="name" /></label>
            <label className="field">Email<input name="email" type="email" required /></label>
            <label className="field">Password<input name="password" type="text" minLength={8} required autoComplete="off" /></label>
            <div><button type="submit">Add</button></div>
          </form>
        </div>
        <div className="card">
          <h2 style={{ marginTop: 0 }}>Who can confirm streams</h2>
          <p className="small muted">
            Only these people can change a stream&rsquo;s status (Tentative / Confirmed) on the schedule, one by one or in bulk.
            Everyone else on the ops team sees the status but can&rsquo;t change it. Matched by login email.
          </p>
          <ul style={{ margin: '0 0 10px', paddingLeft: 18 }}>
            {editors.map(e => {
              const a = admins.find(x => x.email.toLowerCase() === e);
              return <li key={e}>{a?.name ? <>{a.name} <span className="small muted">{e}</span></> : e}{a ? '' : <span className="small muted"> (no login yet)</span>}</li>;
            })}
          </ul>
          {canEditList ? (
            <form action={saveStatusEditors}>
              <label className="field">Emails, one per line or comma-separated
                <textarea name="emails" rows={3} defaultValue={editors.join('\n')} />
              </label>
              <div style={{ marginTop: 8 }}><button type="submit" className="primary">Save</button></div>
            </form>
          ) : <p className="small muted" style={{ margin: 0 }}>Only the people on this list can change it.</p>}
        </div>
      </div>
    </>
  );
}

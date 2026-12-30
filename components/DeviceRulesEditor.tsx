'use client';

import { useState } from 'react';
import MultiFilter from './MultiFilter';
import type { DeviceRules, PhoneRule, RoomRule, LaptopRule, BrandDeviceRule } from '@/lib/autoAssign';

/** The accounts in a login list, spelled out under its dropdown. */
const Names = ({ list }: { list: string[] }) => list.length > 1 ? <div className="small muted login-names">{list.join(', ')}</div> : null;

/** Edits the phone, laptop and room rules used by "Assign phones & rooms" on a schedule. */
export default function DeviceRulesEditor({ initial, phones, laptops, brands, rooms, hosts, action, custom, note }: {
  initial: DeviceRules;
  phones: string[];
  laptops: string[];
  brands: string[];
  rooms: string[];
  hosts: string[];
  action: (f: FormData) => void;
  custom: boolean;
  note: string | null;
}) {
  // Every phone in the device list gets a row, in the saved order first.
  const rowsFor = (r: DeviceRules): PhoneRule[] => [
    ...r.phones.filter(p => phones.includes(p.phone)),
    ...phones.filter(p => !r.phones.some(x => x.phone === p)).map(phone => ({ phone, laptop: '', brands: [], only: false, shopee: true })),
  ];
  // Older rules have "brands" + "Any Shopee" instead of logins: start the logins from those.
  const withLogins = (p: PhoneRule): PhoneRule => p.tiktokBrands != null || p.shopeeBrands != null ? p
    : { ...p, tiktokBrands: p.brands.length ? p.brands : [], shopeeBrands: p.shopee ? brands : p.brands };
  const laptopRows = (r: DeviceRules): LaptopRule[] => laptops.map(l => r.laptopLogins?.find(x => x.laptop === l) || { laptop: l, tiktokBrands: [], shopeeBrands: [] });
  const [rules, setRules] = useState<DeviceRules>({ ...initial, phones: rowsFor(initial).map(withLogins), laptopLogins: laptopRows(initial) });
  const bd = rules.brandDevices || [];
  const setBd = (i: number, patch: Partial<BrandDeviceRule>) => set({ brandDevices: bd.map((r, j) => j === i ? { ...r, ...patch } : r) });
  const setChoice = (i: number, k: number, patch: Partial<{ phone: string; laptop: string }>) =>
    setBd(i, { choices: bd[i].choices.map((c, j) => j === k ? { ...c, ...patch } : c) });
  const setLaptop = (i: number, patch: Partial<LaptopRule>) => set({ laptopLogins: rules.laptopLogins!.map((p, j) => j === i ? { ...p, ...patch } : p) });
  const set = (patch: Partial<DeviceRules>) => setRules(r => ({ ...r, ...patch }));
  const setPhone = (i: number, patch: Partial<PhoneRule>) => set({ phones: rules.phones.map((p, j) => j === i ? { ...p, ...patch } : p) });
  const move = (i: number, d: number) => {
    const list = [...rules.phones]; const [x] = list.splice(i, 1); list.splice(i + d, 0, x); set({ phones: list });
  };
  const setRoom = (i: number, patch: Partial<RoomRule>) => set({ roomRules: rules.roomRules.map((r, j) => j === i ? { ...r, ...patch } : r) });
  const opts = (xs: string[]) => xs.map(x => ({ value: x, label: x }));
  // Login lists can name accounts that aren't app brands (e.g. Durex): keep them as options.
  const loginOpts = (v: string[] | undefined) => opts([...new Set([...brands, ...(v || [])])]);

  if (!phones.length) return (
    <p className="muted">Add your phones and laptops under <a href="/admin/settings#devices">Brands, rooms &amp; team → Devices</a> first, then set up their rules here.</p>
  );

  return (
    <form action={action}>
      {/* Laptops with no logins ticked aren't saved, so they stay unrestricted. Phones keep "brands" in step with their logins. */}
      <input type="hidden" name="rules" value={JSON.stringify({ ...rules,
        phones: rules.phones.map(p => ({ ...p, brands: [...new Set([...(p.tiktokBrands || []), ...(p.shopeeBrands || [])])] })),
        laptopLogins: rules.laptopLogins!.filter(l => l.tiktokBrands.length || l.shopeeBrands.length) })} />

      <h3>Phones</h3>
      <p className="small muted">Tried top to bottom when nothing else decides. <strong>TikTok logins</strong> and <strong>Shopee logins</strong> are the accounts each phone is logged in to; a stream only goes on a phone logged in to its brand on that platform.</p>
      <div className="table-wrap">
        <table className="compact dev-rules">
          <thead><tr><th></th><th>Phone</th><th>Paired laptop (OBS / TikTok LIVE Studio)</th><th>TikTok logins</th><th>Shopee logins</th><th>Only these brands</th><th>Last resort</th><th>Notes</th></tr></thead>
          <tbody>
            {rules.phones.map((p, i) => (
              <tr key={p.phone}>
                <td className="nowrap">
                  <button type="button" className="link" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                  <button type="button" className="link" disabled={i === rules.phones.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                </td>
                <td><strong>{p.phone}</strong>{p.model && <div className="small muted nw">{p.model}</div>}</td>
                <td>
                  <select value={p.laptop} onChange={e => setPhone(i, { laptop: e.target.value })}>
                    <option value="">None</option>
                    {laptops.map(l => <option key={l}>{l}</option>)}
                  </select>
                </td>
                <td><MultiFilter label={`TikTok logins on ${p.phone}`} allLabel="None" noun="brands" options={loginOpts(p.tiktokBrands)} value={p.tiktokBrands || []} onChange={v => setPhone(i, { tiktokBrands: v })} /><Names list={p.tiktokBrands || []} /></td>
                <td><MultiFilter label={`Shopee logins on ${p.phone}`} allLabel="None" noun="brands" options={loginOpts(p.shopeeBrands)} value={p.shopeeBrands || []} onChange={v => setPhone(i, { shopeeBrands: v })} /><Names list={p.shopeeBrands || []} /></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked={p.only} onChange={e => setPhone(i, { only: e.target.checked })} aria-label={`${p.phone} only for its brands`} /></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked={!!p.lastResort} onChange={e => setPhone(i, { lastResort: e.target.checked })} aria-label={`${p.phone} last resort`} /></td>
                <td><input value={p.note || ''} onChange={e => setPhone(i, { note: e.target.value })} placeholder="Notes" aria-label={`Notes for ${p.phone}`} style={{ minWidth: 160 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: 14 }}>Laptop logins</h3>
      <p className="small muted">Accounts each laptop is logged in to (OBS / TikTok LIVE Studio, Shopee). A laptop with logins ticked only goes to those brands; leave both empty for no limit.</p>
      <div className="table-wrap">
        <table className="compact dev-rules">
          <thead><tr><th>Laptop</th><th>TikTok logins</th><th>Shopee logins</th><th>Notes</th></tr></thead>
          <tbody>
            {rules.laptopLogins!.map((l, i) => (
              <tr key={l.laptop}>
                <td><strong>{l.laptop}</strong>{l.model && <div className="small muted nw">{l.model}</div>}</td>
                <td><MultiFilter label={`TikTok logins on ${l.laptop}`} allLabel="None" noun="brands" options={loginOpts(l.tiktokBrands)} value={l.tiktokBrands} onChange={v => setLaptop(i, { tiktokBrands: v })} /><Names list={l.tiktokBrands} /></td>
                <td><MultiFilter label={`Shopee logins on ${l.laptop}`} allLabel="None" noun="brands" options={loginOpts(l.shopeeBrands)} value={l.shopeeBrands} onChange={v => setLaptop(i, { shopeeBrands: v })} /><Names list={l.shopeeBrands} /></td>
                <td><input value={l.note || ''} onChange={e => setLaptop(i, { note: e.target.value })} placeholder="Notes" aria-label={`Notes for ${l.laptop}`} style={{ minWidth: 200 }} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h3 style={{ marginTop: 14 }}>Brand preferences</h3>
      <p className="small muted">For some brands, try particular devices first, in order. A choice with a phone and a laptop is used only when both are free; a choice with just a laptop gives that laptop and picks the phone as usual. These win over the login lists above. With <em>Keep these devices for these brands</em> ticked, other brands get those phones only when no other suitable phone is free, and those laptops after the other laptops (but before the spare ones, like the Chromebook) and only when no stream of these brands needs them at the same time. Their phone&ndash;laptop pairing isn&rsquo;t forced on other brands.</p>
      <div className="table-wrap">
        <table className="compact dev-rules">
          <thead><tr><th>Brands</th><th>Platform</th><th>Try, in order</th><th></th></tr></thead>
          <tbody>
            {bd.map((r, i) => (
              <tr key={i}>
                <td><MultiFilter label="Brands" allLabel="Pick brands" noun="brands" options={opts(brands)} value={r.brands} onChange={v => setBd(i, { brands: v })} /><Names list={r.brands} /></td>
                <td><select value={r.platform} onChange={e => setBd(i, { platform: e.target.value as BrandDeviceRule['platform'] })}>
                  <option value="">Any</option><option value="tiktok">TikTok</option><option value="shopee">Shopee</option></select></td>
                <td>
                  {r.choices.map((c, k) => (
                    <div key={k} className="inline" style={{ display: 'flex', marginBottom: 4 }}>
                      <span className="small muted" style={{ width: 44 }}>{k === 0 ? 'First' : 'Then'}</span>
                      <select value={c.phone} onChange={e => setChoice(i, k, { phone: e.target.value })} aria-label="Phone">
                        <option value="">Any phone</option>{phones.map(p => <option key={p}>{p}</option>)}</select>
                      <span className="small muted">+</span>
                      <select value={c.laptop} onChange={e => setChoice(i, k, { laptop: e.target.value })} aria-label="Laptop">
                        <option value="">Any laptop</option>{laptops.map(l => <option key={l}>{l}</option>)}</select>
                      <button type="button" className="link danger" onClick={() => setBd(i, { choices: r.choices.filter((_, j) => j !== k) })} aria-label="Remove this choice">✕</button>
                    </div>
                  ))}
                  <button type="button" className="link" onClick={() => setBd(i, { choices: [...r.choices, { phone: '', laptop: '' }] })}>+ Add a choice</button>
                </td>
                <td>
                  <label className="inline small nw"><input type="checkbox" checked={r.keep !== false} onChange={e => setBd(i, { keep: e.target.checked })} /> Keep these devices for these brands</label>
                  <button type="button" className="link danger" onClick={() => set({ brandDevices: bd.filter((_, j) => j !== i) })}>Remove</button>
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <button type="button" onClick={() => set({ brandDevices: [...bd, { brands: [], platform: '', choices: [{ phone: '', laptop: '' }, { phone: '', laptop: '' }] }] })}>Add brand preference</button>

      <div className="grid2" style={{ marginTop: 14 }}>
        <div>
          <h3>Spare laptops</h3>
          <p className="small muted">Used last, in this order, only when no other laptop is free (e.g. the Chromebook). Every other laptop is tried first.</p>
          <MultiFilter label="Spare laptops" allLabel="None" noun="laptops" options={opts(laptops)} value={rules.spareLaptops} onChange={v => set({ spareLaptops: v })} />
          {!rules.spareLaptops.length && laptops.some(l => /chrome\s*book/i.test(l)) && <p className="small muted" style={{ margin: '4px 0 0' }}>None picked, so the Chromebook is treated as the spare.</p>}
        </div>
        <div>
          <h3>Shared Shopee logins</h3>
          <p className="small muted">Brands on one Shopee link. Only one can be live on Shopee at a time; back-to-back streams stay on the same phone so nobody logs in again.</p>
          {rules.shopeeGroups.map((g, i) => (
            <div key={i} className="inline" style={{ marginBottom: 6 }}>
              <MultiFilter label="Brands sharing a login" allLabel="Pick brands" noun="brands" options={opts(brands)} value={g}
                onChange={v => set({ shopeeGroups: rules.shopeeGroups.map((x, j) => j === i ? v : x) })} />
              <button type="button" className="link danger" onClick={() => set({ shopeeGroups: rules.shopeeGroups.filter((_, j) => j !== i) })}>Remove</button>
            </div>
          ))}
          <button type="button" onClick={() => set({ shopeeGroups: [...rules.shopeeGroups, []] })}>Add shared login</button>
        </div>
      </div>

      <h3 style={{ marginTop: 18 }}>Rooms that don&rsquo;t need a phone or laptop</h3>
      <p className="small muted">Streams in these rooms get no phone or laptop, and any they already have are taken off so they&rsquo;re free for other streams.</p>
      <MultiFilter label="Rooms with no phone or laptop" allLabel="None" noun="rooms" options={opts(rooms)} value={rules.noDeviceRooms || []} onChange={v => set({ noDeviceRooms: v })} />

      <h3 style={{ marginTop: 18 }}>Rooms that don&rsquo;t need an admin</h3>
      <p className="small muted">Streams in these rooms show <em>Not needed</em> in the Admin column instead of <em>No admin</em>, and are left out of the <em>No admin</em> filter. You can still add an admin if you want one.</p>
      <MultiFilter label="Rooms with no admin needed" allLabel="None" noun="rooms" options={opts(rooms)} value={rules.noAdminRooms || []} onChange={v => set({ noAdminRooms: v })} />

      <h3 style={{ marginTop: 18 }}>Rooms</h3>
      <p className="small muted">Rooms are tried in the order on Brands, rooms &amp; team (last-resort rooms last), within the rooms each host may use. Add rules below to limit a brand to some rooms or try one first.</p>
      <div className="table-wrap">
        <table className="compact dev-rules">
          <thead><tr><th>Brand</th><th>Platform</th><th>Allowed rooms</th><th>Try first</th><th></th></tr></thead>
          <tbody>
            {rules.roomRules.map((r, i) => (
              <tr key={i}>
                <td><select value={r.brand} onChange={e => setRoom(i, { brand: e.target.value })}><option value="">Brand</option>{brands.map(b => <option key={b}>{b}</option>)}</select></td>
                <td><select value={r.platform} onChange={e => setRoom(i, { platform: e.target.value as RoomRule['platform'] })}>
                  <option value="">Any</option><option value="tiktok">TikTok</option><option value="shopee">Shopee</option></select></td>
                <td><MultiFilter label="Allowed rooms" allLabel="Any room" noun="rooms" options={opts(rooms)} value={r.rooms} onChange={v => setRoom(i, { rooms: v })} /></td>
                <td><select value={r.prefer} onChange={e => setRoom(i, { prefer: e.target.value })}><option value="">No preference</option>{rooms.map(x => <option key={x}>{x}</option>)}</select></td>
                <td><button type="button" className="link danger" onClick={() => set({ roomRules: rules.roomRules.filter((_, j) => j !== i) })}>Remove</button></td>
              </tr>
            ))}
            {rules.hostRooms.map((h, i) => (
              <tr key={'h' + i}>
                <td colSpan={3}>
                  Host <select value={h.host} onChange={e => set({ hostRooms: rules.hostRooms.map((x, j) => j === i ? { ...x, host: e.target.value } : x) })}>
                    <option value="">Host</option>{hosts.map(x => <option key={x}>{x}</option>)}</select> gets this room when it&rsquo;s free
                </td>
                <td><select value={h.room} onChange={e => set({ hostRooms: rules.hostRooms.map((x, j) => j === i ? { ...x, room: e.target.value } : x) })}>
                  <option value="">Room</option>{rooms.map(x => <option key={x}>{x}</option>)}</select></td>
                <td><button type="button" className="link danger" onClick={() => set({ hostRooms: rules.hostRooms.filter((_, j) => j !== i) })}>Remove</button></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
      <div className="inline" style={{ marginTop: 8, flexWrap: 'wrap' }}>
        <button type="button" onClick={() => set({ roomRules: [...rules.roomRules, { brand: '', platform: '', rooms: [], prefer: '' }] })}>Add brand rule</button>
        <button type="button" onClick={() => set({ hostRooms: [...rules.hostRooms, { host: '', room: '' }] })}>Add host room</button>
      </div>

      <div className="inline" style={{ justifyContent: 'space-between', marginTop: 16, flexWrap: 'wrap', width: '100%' }}>
        <span className="small muted">{custom ? (note ? `Last changed ${note}.` : 'Saved rules.') : 'Using the defaults from the master sheet’s device list.'}</span>
        <span className="inline">
          {custom && <button type="submit" name="reset" value="1" className="link" formNoValidate>Reset to defaults</button>}
          <button type="submit" className="primary">Save phone &amp; room rules</button>
        </span>
      </div>
    </form>
  );
}

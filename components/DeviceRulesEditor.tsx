'use client';

import { useState } from 'react';
import MultiFilter from './MultiFilter';
import type { DeviceRules, PhoneRule, RoomRule } from '@/lib/autoAssign';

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
  const [rules, setRules] = useState<DeviceRules>({ ...initial, phones: rowsFor(initial) });
  const set = (patch: Partial<DeviceRules>) => setRules(r => ({ ...r, ...patch }));
  const setPhone = (i: number, patch: Partial<PhoneRule>) => set({ phones: rules.phones.map((p, j) => j === i ? { ...p, ...patch } : p) });
  const move = (i: number, d: number) => {
    const list = [...rules.phones]; const [x] = list.splice(i, 1); list.splice(i + d, 0, x); set({ phones: list });
  };
  const setRoom = (i: number, patch: Partial<RoomRule>) => set({ roomRules: rules.roomRules.map((r, j) => j === i ? { ...r, ...patch } : r) });
  const opts = (xs: string[]) => xs.map(x => ({ value: x, label: x }));

  if (!phones.length) return (
    <p className="muted">Add your phones and laptops under <a href="/admin/settings#devices">Brands, rooms &amp; team → Devices</a> first, then set up their rules here.</p>
  );

  return (
    <form action={action}>
      <input type="hidden" name="rules" value={JSON.stringify(rules)} />

      <h3>Phones</h3>
      <p className="small muted">Tried top to bottom when nothing else decides. A phone&rsquo;s <strong>brands</strong> are the accounts it&rsquo;s set up for; it gets those brands first.
        <strong> Any Shopee</strong> marks the fluid Shopee phones that can log in to any brand&rsquo;s Shopee account (others only do Shopee for their own brands).</p>
      <div className="table-wrap">
        <table className="compact dev-rules">
          <thead><tr><th></th><th>Phone</th><th>Paired laptop (OBS / TikTok LIVE Studio)</th><th>Brands</th><th>Only these brands</th><th>Any Shopee</th></tr></thead>
          <tbody>
            {rules.phones.map((p, i) => (
              <tr key={p.phone}>
                <td className="nowrap">
                  <button type="button" className="link" disabled={i === 0} onClick={() => move(i, -1)} aria-label="Move up">↑</button>
                  <button type="button" className="link" disabled={i === rules.phones.length - 1} onClick={() => move(i, 1)} aria-label="Move down">↓</button>
                </td>
                <td><strong>{p.phone}</strong></td>
                <td>
                  <select value={p.laptop} onChange={e => setPhone(i, { laptop: e.target.value })}>
                    <option value="">None</option>
                    {laptops.map(l => <option key={l}>{l}</option>)}
                  </select>
                </td>
                <td><MultiFilter label={`Brands for ${p.phone}`} allLabel="Any brand" noun="brands" options={opts(brands)} value={p.brands} onChange={v => setPhone(i, { brands: v })} /></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked={p.only} disabled={!p.brands.length} onChange={e => setPhone(i, { only: e.target.checked })} aria-label={`${p.phone} only for its brands`} /></td>
                <td style={{ textAlign: 'center' }}><input type="checkbox" checked={p.shopee} onChange={e => setPhone(i, { shopee: e.target.checked })} aria-label={`${p.phone} can log in to any Shopee account`} /></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <div className="grid2" style={{ marginTop: 14 }}>
        <div>
          <h3>Spare laptops</h3>
          <p className="small muted">Handed out, in this order, when a stream&rsquo;s paired laptop is busy or its phone has none.</p>
          <MultiFilter label="Spare laptops" allLabel="None" noun="laptops" options={opts(laptops)} value={rules.spareLaptops} onChange={v => set({ spareLaptops: v })} />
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

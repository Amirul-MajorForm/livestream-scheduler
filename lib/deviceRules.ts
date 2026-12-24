import 'server-only';
import { query } from './db';
import { getSetting } from './settings';
import { defaultRules, type DeviceRules } from './autoAssign';

/** The saved phone, laptop and room rules, or the defaults built from the device list. */
export async function loadDeviceRules() {
  const [devices, brands, rooms, saved] = await Promise.all([
    query('SELECT name, kind FROM devices ORDER BY kind, sort_order, name'),
    query('SELECT name FROM brands ORDER BY sort_order, name'),
    query('SELECT name, status FROM rooms ORDER BY sort_order, id'),
    getSetting<DeviceRules | null>('device_rules', null),
  ]);
  const phones = devices.filter(d => d.kind === 'phone').map(d => String(d.name));
  const laptops = devices.filter(d => d.kind === 'computer').map(d => String(d.name));
  const brandNames = brands.map(b => String(b.name));
  const roomList = rooms.map(r => ({ name: String(r.name), status: String(r.status) }));
  const rules = saved.value ?? defaultRules(phones, laptops, brandNames, roomList.map(r => r.name));
  return { rules, custom: saved.value != null, updatedAt: saved.updatedAt, updatedBy: saved.updatedBy, phones, laptops, brands: brandNames, rooms: roomList };
}

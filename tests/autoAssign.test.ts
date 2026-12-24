import test from 'node:test';
import assert from 'node:assert/strict';
import { autoAssign, defaultRules, type AssignStream } from '../lib/autoAssign';

const phones = ['Phone 1', 'Phone 2', 'Phone 3', 'Phone 4', 'Phone 5', 'Phone 6'];
const laptops = ['Pink Macbook', 'Silver Macbook', 'Citrus Macbook', 'Chromebook'];
const brands = ['OATSIDE', 'The Ordinary', 'Shiseido Professional', 'Schwarzkopf Professional', 'BLACKMORES', 'MOOM', 'Lycocelle', 'Sebamed'];
const rooms = ['MajorStudio Window', 'MajorStudio Shelves', 'MajorStudio Common', 'Tanah Merah', 'Dakota'];
const rules = defaultRules(phones, laptops, brands, rooms);
let id = 0;
const st = (brand: string, platform: string, start = 1200, extra: Partial<AssignStream> = {}): AssignStream => ({
  id: ++id, date: '2027-01-05', start_min: start, end_min: start + 120, brand, platform, host_name: 'H' + id, host_id: id,
  room: '', phone: '', computer: '', target: true, roomEditable: true, ...extra,
});
const run = (streams: AssignStream[], mode: 'fill' | 'all' = 'fill') => autoAssign({
  streams, rules, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode,
});

test('default rules come from the device list', () => {
  assert.equal(rules.phones.find(p => p.phone === 'Phone 2')!.only, true);
  assert.equal(rules.phones.find(p => p.phone === 'Phone 3')!.laptop, 'Pink Macbook');
  assert.equal(rules.phones.find(p => p.phone === 'Phone 5')!.laptop, 'Citrus Macbook');
  assert.deepEqual(rules.spareLaptops[0], 'Chromebook');
  assert.equal(rules.shopeeGroups[0].length, 4);
});

test('home phones, paired laptops, two phones for dual streams', () => {
  const a = st('OATSIDE', 'TikTok & Shopee'), b = st('The Ordinary', 'TikTok'), c = st('BLACKMORES', 'Shopee');
  const r = run([a, b, c]);
  const by = new Map(r.changes.map(x => [x.id, x]));
  assert.equal(by.get(a.id)!.phone, 'Phone 1, Phone 2');
  assert.equal(by.get(b.id)!.phone, 'Phone 3');
  assert.equal(by.get(b.id)!.computer, 'Pink Macbook');
  assert.match(by.get(c.id)!.phone!, /Phone [45]/);
  assert.equal(new Set([...by.values()].map(x => x.computer)).size, 3, 'no laptop shared');
  assert.equal(new Set([...by.values()].map(x => x.room)).size, 3, 'no room shared');
  assert.notEqual(by.get(a.id)!.room, 'MajorStudio Window', 'OATSIDE stays out of Window');
  assert.equal(by.get(b.id)!.room, 'MajorStudio Window', 'The Ordinary TikTok prefers Window');
});

test('phone 2 never goes to another brand and busy phones are skipped', () => {
  const list = [st('The Ordinary', 'TikTok'), st('Shiseido Professional', 'Shopee'), st('BLACKMORES', 'TikTok'), st('MOOM', 'TikTok'), st('Lycocelle', 'TikTok', 1200, { platform: 'TikTok' })];
  const r = run(list);
  const used = r.changes.map(x => x.phone);
  assert.ok(!used.some(p => p?.includes('Phone 2')));
  assert.equal(new Set(used).size, used.length);
});

test('shared Shopee login at the same time is flagged, and the next stream keeps the phone', () => {
  const a = st('Sebamed', 'Shopee', 1080), b = st('Shiseido Professional', 'Shopee', 1200), c = st('Schwarzkopf Professional', 'Shopee', 1200);
  const r = run([a, b, c]);
  assert.ok(r.warnings.some(w => w.includes('Shopee login')));
  const ph = new Map(r.changes.map(x => [x.id, x.phone]));
  assert.equal(ph.get(b.id), ph.get(a.id), 'same login after Sebamed stays on its phone');
});

test('fill mode keeps what is set; non-target streams block their devices', () => {
  const keep = st('The Ordinary', 'TikTok', 1200, { phone: 'Phone 3', computer: 'Pink Macbook', room: 'MajorStudio Window', target: false });
  const b = st('Shiseido Professional', 'Shopee');
  const r = run([keep, b]);
  assert.ok(!r.changes.some(x => x.id === keep.id));
  const c = r.changes.find(x => x.id === b.id)!;
  assert.equal(c.phone, 'Phone 6');
  assert.equal(c.computer, 'Silver Macbook');
  assert.notEqual(c.room, 'MajorStudio Window');
});

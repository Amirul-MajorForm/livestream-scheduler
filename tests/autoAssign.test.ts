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

/* ---- Logins (which accounts each phone / laptop is logged in to) ---- */
import { applyLoginList } from '../lib/deviceLogins';
import { sameBrand } from '../lib/autoAssign';

test('login-list names match the app’s brands', () => {
  assert.ok(sameBrand('Blackmores', 'BLACKMORES'));
  assert.ok(sameBrand('Blackmores', 'Blackmores Professional'));
  assert.ok(sameBrand('The Ordinary SG', 'The Ordinary'));
  assert.ok(sameBrand('SKP', 'Schwarzkopf Professional'));
  assert.ok(!sameBrand('MOOM', 'Mentholatum'));
});

test('the login list fills logins, pairs and flags, and keeps the other rules', () => {
  const { rules: r, missing } = applyLoginList(rules, phones, laptops, brands);
  assert.deepEqual(missing, []);
  const p = (n: string) => r.phones.find(x => x.phone === n)!;
  assert.deepEqual(p('Phone 3').tiktokBrands, ['Dettol', 'Durex', 'The Ordinary', 'Sebamed']);
  assert.deepEqual(p('Phone 4').shopeeBrands, ['BLACKMORES', 'Lycocelle']);
  assert.equal(p('Phone 2').only, true);
  assert.equal(p('Phone 1').lastResort, true);
  assert.equal(p('Phone 6').laptop, 'Silver Macbook');
  assert.equal(r.laptopLogins!.find(l => l.laptop === 'Pink Macbook')!.shopeeBrands.includes('Schwarzkopf Professional'), true);
  assert.deepEqual(r.roomRules, rules.roomRules);
});

test('with logins, a stream only goes on a phone logged in to its brand on that platform', () => {
  const { rules: r } = applyLoginList(rules, phones, laptops, brands);
  const go = (streams: AssignStream[]) => autoAssign({ streams, rules: r, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  // MOOM on TikTok: phones 4, 5, 6 are logged in; Sebamed on Shopee: 5 or 6.
  const a = st('MOOM', 'TikTok'), b = st('Sebamed', 'Shopee');
  const res = go([a, b]);
  const by = new Map(res.changes.map(x => [x.id, x]));
  assert.match(by.get(a.id)!.phone!, /Phone [456]/);
  assert.match(by.get(b.id)!.phone!, /Phone [56]/);
  // Three Sebamed TikTok streams at once: only 3 and 5 are logged in, so the third gets a free phone with a log-in warning (never phone 2).
  const many = [st('Sebamed', 'TikTok', 600), st('Sebamed', 'TikTok', 600), st('Sebamed', 'TikTok', 600)];
  const res2 = go(many);
  const got = res2.changes.map(x => x.phone);
  assert.ok(!got.some(x => x === 'Phone 2'));
  assert.ok(res2.warnings.some(w => /isn’t logged in to Sebamed’s TikTok/.test(w)), res2.warnings.join('\n'));
  // Phone 1 (last resort) only when nothing else logged in is free: Oatside TikTok on its own gets phone 2? No, phone 2 is Oatside-only and logged in.
  const o = st('OATSIDE', 'TikTok', 900);
  assert.equal(go([o]).changes[0].phone, 'Phone 2');
});

test('rooms set as needing no devices get no phone or laptop, and lose any they had', () => {
  const r2 = { ...rules, noDeviceRooms: ['Tanah Merah'] };
  const a = st('BLACKMORES', 'Shopee', 1200, { room: 'Tanah Merah', roomEditable: false, phone: 'Phone 4', computer: 'Chromebook' });
  const b = st('MOOM', 'TikTok', 1200);
  const res = autoAssign({ streams: [a, b], rules: r2, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  const ca = res.changes.find(c => c.id === a.id)!;
  assert.equal(ca.phone, ''); assert.equal(ca.computer, '');
  assert.ok(res.changes.find(c => c.id === b.id)!.phone);
});

test('brand device preference: phone 6 + silver first, then the pink laptop', () => {
  const { rules: base } = applyLoginList(rules, phones, laptops, brands);
  const r2 = { ...base, brandDevices: [{ brands: ['Shiseido Professional', 'Schwarzkopf Professional', 'The Ordinary'], platform: '' as const,
    choices: [{ phone: 'Phone 6', laptop: 'Silver Macbook' }, { phone: '', laptop: 'Pink Macbook' }] }] };
  const go = (streams: AssignStream[]) => autoAssign({ streams, rules: r2, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  const a = st('Shiseido Professional', 'Shopee', 600), b = st('Schwarzkopf Professional', 'Shopee', 600);
  const res = go([a, b]);
  const by = new Map(res.changes.map(x => [x.id, x]));
  assert.equal(by.get(a.id)!.phone, 'Phone 6'); assert.equal(by.get(a.id)!.computer, 'Silver Macbook');
  assert.notEqual(by.get(b.id)!.phone, 'Phone 6'); assert.equal(by.get(b.id)!.computer, 'Pink Macbook');
  assert.ok(!res.warnings.some(w => /Phone 6 isn’t logged in/.test(w)));
});

test('macbooks are used before the spare chromebook', () => {
  const s1 = st('BLACKMORES', 'Shopee', 600);
  const r = autoAssign({ streams: [s1], rules, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  assert.notEqual(r.changes[0].computer, 'Chromebook');
});

test('devices kept for some brands go to other brands only when nothing else is free', () => {
  const { rules: base } = applyLoginList(rules, phones, laptops, brands);
  const r2 = { ...base, brandDevices: [{ brands: ['Shiseido Professional', 'Schwarzkopf Professional', 'The Ordinary'], platform: '' as const, keep: true,
    choices: [{ phone: 'Phone 6', laptop: 'Silver Macbook' }, { phone: '', laptop: 'Pink Macbook' }] }] };
  const go = (streams: AssignStream[]) => autoAssign({ streams, rules: r2, phones, laptops, rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  const m = st('MOOM', 'TikTok', 600);
  const c = go([m]).changes[0];
  assert.notEqual(c.phone, 'Phone 6');
  // Three Blackmores Shopee streams at once: the Macbooks (kept ones included) before the Chromebook.
  const bl = [st('BLACKMORES', 'Shopee', 900), st('BLACKMORES', 'Shopee', 900), st('BLACKMORES', 'Shopee', 900)];
  const got = go(bl).changes.map(x => x.computer);
  assert.ok(!got.includes('Chromebook'), got.join());
  // But a kept laptop isn't taken when a Shiseido stream at the same time needs it.
  const sh = st('Shiseido Professional', 'Shopee', 1300), b2 = st('BLACKMORES', 'Shopee', 1300, { id: 1 });
  const r = go([b2, sh]).changes;
  assert.equal(r.find(x => x.id === sh.id)!.computer, 'Silver Macbook');
});

test('with no spare laptops set, the Chromebook still comes after the Macbooks', () => {
  const r2 = { ...rules, spareLaptops: [], phones: rules.phones.map(p => ({ ...p, laptop: '' })) };
  const go = (streams: AssignStream[]) => autoAssign({ streams, rules: r2, phones, laptops: ['Chromebook', 'Pink Macbook', 'Silver Macbook'], rooms: rooms.map(name => ({ name, status: 'available' })), hostRooms: new Map(), mode: 'fill' });
  const got = go([st('BLACKMORES', 'Shopee', 900), st('MOOM', 'TikTok', 900)]).changes.map(x => x.computer);
  assert.ok(!got.includes('Chromebook'), got.join());
});

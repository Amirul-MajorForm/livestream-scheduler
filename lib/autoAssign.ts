import { parsePlatforms } from './scheduler';

/**
 * Rules for handing out phones, laptops and rooms to streams. Saved under Planning rules
 * (settings key 'device_rules'); defaults come from the Logins tab of the old master sheet.
 */
export interface PhoneRule {
  phone: string;
  /** Laptop paired with this phone for OBS / TikTok LIVE Studio; '' = none. */
  laptop: string;
  /** Brands this phone is set up for; it's tried first for them. */
  brands: string[];
  /** Only ever used for the brands above (e.g. a phone kept for OATSIDE). */
  only: boolean;
  /** Can log in to any brand's Shopee account (the "fluid" Shopee phones). Without it, Shopee only for its own brands. */
  shopee: boolean;
  /** Accounts this phone is logged in to on TikTok / Shopee. When set, they decide which streams it can take. */
  tiktokBrands?: string[];
  shopeeBrands?: string[];
  /** Only when nothing else is free (e.g. an old phone with a dying battery). */
  lastResort?: boolean;
  model?: string;
  note?: string;
}

/** A laptop's own logins (OBS / TikTok LIVE Studio, Shopee seller centre). */
export interface LaptopRule {
  laptop: string;
  tiktokBrands: string[];
  shopeeBrands: string[];
  model?: string;
  note?: string;
}

export interface RoomRule {
  brand: string;
  /** '' = any platform, else 'tiktok' or 'shopee' (a TikTok & Shopee stream matches both). */
  platform: '' | 'tiktok' | 'shopee';
  /** Rooms the brand may use; empty = any room. */
  rooms: string[];
  /** Room to try first; '' = follow the room order. */
  prefer: string;
}

export interface DeviceRules {
  phones: PhoneRule[];
  /** Laptops to hand out when a stream's paired laptop is busy, in order (e.g. Chromebook). */
  spareLaptops: string[];
  /** Brands that log in through the same Shopee account, so only one of them can be live on Shopee at a time. */
  shopeeGroups: string[][];
  roomRules: RoomRule[];
  /** Hosts who should get a particular room when it's free (e.g. their own location). */
  hostRooms: { host: string; room: string }[];
  laptopLogins?: LaptopRule[];
  /** Rooms where streams don't use the studio's phones or laptops (e.g. a brand's own space). */
  noDeviceRooms?: string[];
  /** Rooms whose streams don't need an admin (shown as "Not needed" on the schedule). */
  noAdminRooms?: string[];
  brandDevices?: BrandDeviceRule[];
}

/**
 * "For these brands, try this phone + laptop first, then this one…". An explicit choice: it's used even
 * if the device's login list doesn't show the brand. A choice can name just a laptop (phone picked as usual).
 */
export interface BrandDeviceRule {
  brands: string[];
  platform: '' | 'tiktok' | 'shopee';
  choices: { phone: string; laptop: string }[];
  /** Keep the named devices for these brands: other brands get them only when nothing else is free. Default on. */
  keep?: boolean;
}

/**
 * Brand names as written on a login list ("Blackmores", "The Ordinary SG", "SKP") against the app's
 * brands ("Blackmores Professional", "The Ordinary", "Schwarzkopf Professional").
 */
const ALIAS: Record<string, string> = { skp: 'schwarzkopf', shd: 'shiseido' };
export function sameBrand(a: string, b: string) {
  const n = (x: string) => { const k = lc(x).replace(/\b(sg|my)\b/g, '').replace(/[^a-z0-9]+/g, ''); return ALIAS[k] || k; };
  const x = n(a), y = n(b);
  if (!x || !y) return false;
  return x === y || (Math.min(x.length, y.length) >= 4 && (x.startsWith(y) || y.startsWith(x)));
}
export const loggedIn = (list: string[] | undefined, brand: string) => !!list?.some(b => sameBrand(b, brand));

export const EMPTY_RULES: DeviceRules = { phones: [], spareLaptops: [], shopeeGroups: [], roomRules: [], hostRooms: [] };

const lc = (s: string) => String(s || '').trim().toLowerCase();

/**
 * Starting rules, matched to the phone and laptop names actually in the device list
 * (phones by their number, laptops by colour), so nothing is invented that isn't there.
 */
export function defaultRules(phones: string[], laptops: string[], brands: string[], rooms: string[]): DeviceRules {
  const phoneNo = (n: number) => phones.find(p => new RegExp(`(^|\\D)${n}(\\D|$)`).test(p)) || '';
  const laptop = (word: string) => laptops.find(l => lc(l).includes(word)) || '';
  const brand = (...names: string[]) => names.map(n => brands.find(b => lc(b) === lc(n) || lc(b).startsWith(lc(n)))).filter(Boolean) as string[];
  const room = (word: string) => rooms.filter(r => lc(r).includes(word));
  const studio = room('studio');
  const loreal = brand('The Ordinary', 'Shiseido', 'Schwarzkopf');
  const seed: (Omit<PhoneRule, 'phone'> & { n: number })[] = [
    { n: 1, laptop: '', brands: brand('OATSIDE'), only: false, shopee: false },
    { n: 2, laptop: '', brands: brand('OATSIDE'), only: true, shopee: false },
    { n: 3, laptop: laptop('pink'), brands: loreal, only: false, shopee: true },
    { n: 4, laptop: '', brands: brand('Blackmores', 'MOOM'), only: false, shopee: true },
    { n: 5, laptop: laptop('citrus'), brands: brand('Blackmores', 'MOOM', 'Lycocelle', 'Sebamed'), only: false, shopee: true },
    { n: 6, laptop: laptop('silver'), brands: loreal, only: false, shopee: true },
  ];
  const known = seed.map(s => ({ ...s, phone: phoneNo(s.n) })).filter(s => s.phone).map(({ n, ...r }) => r);
  const rest = phones.filter(p => !known.some(k => k.phone === p)).map(phone => ({ phone, laptop: '', brands: [], only: false, shopee: true }));
  const paired = new Set(known.map(k => k.laptop).filter(Boolean));
  const window = studio.find(r => lc(r).includes('window')) || '';
  return {
    phones: [...known, ...rest],
    spareLaptops: [laptop('chromebook'), laptop('black'), ...laptops.filter(l => !paired.has(l))].filter((v, i, a) => v && a.indexOf(v) === i),
    shopeeGroups: [brand('Sebamed', 'Shiseido', 'Schwarzkopf', 'Lycocelle')].filter(g => g.length > 1),
    roomRules: [
      ...brand('Sebamed').map(b => ({ brand: b, platform: '' as const, rooms: studio, prefer: '' })),
      ...brand('OATSIDE').map(b => ({ brand: b, platform: '' as const, rooms: studio.filter(r => r !== window), prefer: '' })),
      ...brand('The Ordinary').map(b => ({ brand: b, platform: 'tiktok' as const, rooms: [...studio, ...room('tanah')], prefer: window })),
      ...brand('The Ordinary').map(b => ({ brand: b, platform: 'shopee' as const, rooms: [...studio, ...room('dakota')], prefer: '' })),
    ].filter(r => r.rooms.length),
    hostRooms: [],
  };
}

export interface AssignStream {
  id: number;
  date: string;
  start_min: number;
  end_min: number;
  brand: string;
  platform: string;
  host_name: string;
  host_id: number | null;
  room: string;
  phone: string;
  computer: string;
  /** Confirmed and not cancelled: these are the streams the button fills in. */
  target: boolean;
  /** Whether its room may be changed (rooms are locked before December 2026). */
  roomEditable: boolean;
}

export interface AssignInput {
  streams: AssignStream[];
  rules: DeviceRules;
  phones: string[];
  laptops: string[];
  /** In room order; 'unavailable' rooms are never used, 'last resort' ones go last. */
  rooms: { name: string; status: string }[];
  /** host id → rooms they may use (lowercase); missing = any. */
  hostRooms: Map<number, string[]>;
  /** 'fill' = only empty fields; 'all' = redo every confirmed stream. */
  mode: 'fill' | 'all';
}

export interface AssignChange { id: number; phone?: string; computer?: string; room?: string }
export interface AssignResult { changes: AssignChange[]; warnings: string[] }

/** Phones are stored on a stream as "Phone 1, Phone 2" when it needs two. */
export const splitDevices = (v: string) => String(v || '').split(',').map(x => x.trim()).filter(Boolean);

const label = (s: AssignStream) => {
  const [y, m, d] = s.date.split('-').map(Number);
  const day = new Date(Date.UTC(y, m - 1, d)).toLocaleDateString('en-GB', { day: 'numeric', month: 'short', timeZone: 'UTC' });
  const t = (x: number) => String(Math.floor(x / 60) % 24).padStart(2, '0') + ':' + String(x % 60).padStart(2, '0');
  return `${day} ${t(s.start_min)} ${s.brand}`;
};

/**
 * Works out phones, laptops and rooms for the confirmed streams in a schedule. Streams that aren't
 * being changed (other statuses, or fields already filled in 'fill' mode) keep what they have and
 * block those devices and rooms for overlapping streams.
 */
export function autoAssign(input: AssignInput): AssignResult {
  const { rules, mode } = input;
  const warnings: string[] = [];
  const live = input.streams;
  const overlap = (a: AssignStream, b: AssignStream) => a.date === b.date && a.start_min < b.end_min && b.start_min < a.end_min;
  const phoneNames = new Map(input.phones.map(p => [lc(p), p]));
  const laptopNames = new Map(input.laptops.map(p => [lc(p), p]));
  const ruleFor = new Map(rules.phones.map(r => [lc(r.phone), r]));
  const phoneRule = (p: string): PhoneRule => ruleFor.get(lc(p)) || { phone: p, laptop: '', brands: [], only: false, shopee: true };
  // Phone order: the order in the rules, then any phone not in them.
  const phoneOrder = [...rules.phones.map(r => phoneNames.get(lc(r.phone))).filter(Boolean) as string[],
    ...input.phones.filter(p => !ruleFor.has(lc(p)))];

  const redo = (s: AssignStream, field: 'phone' | 'computer' | 'room') =>
    s.target && (mode === 'all' || !s[field]) && (field !== 'room' || s.roomEditable);

  // What each stream holds while we work: starts from what's saved, minus the fields being redone.
  const held = new Map(live.map(s => [s.id, {
    phones: redo(s, 'phone') ? [] as string[] : splitDevices(s.phone),
    computer: redo(s, 'computer') ? '' : s.computer,
    room: redo(s, 'room') ? '' : s.room,
  }]));
  const busy = (s: AssignStream, test: (h: { phones: string[]; computer: string; room: string }) => boolean) =>
    live.some(o => o.id !== s.id && overlap(o, s) && test(held.get(o.id)!));

  const order = live.filter(s => s.target).sort((a, b) => a.date.localeCompare(b.date) || a.start_min - b.start_min || a.id - b.id);

  /* ---- Rooms ---- */
  const usable = input.rooms.filter(r => lc(r.status) !== 'unavailable');
  const roomOrder = [...usable.filter(r => lc(r.status) !== 'last resort'), ...usable.filter(r => lc(r.status) === 'last resort')].map(r => r.name);
  const roomRulesFor = (s: AssignStream) => {
    const pf = parsePlatforms(s.platform);
    return rules.roomRules.filter(r => lc(r.brand) === lc(s.brand) && (!r.platform || !pf || pf.has(r.platform)));
  };
  const allowedRooms = (s: AssignStream) => {
    let list = roomOrder;
    const hr = s.host_id != null ? input.hostRooms.get(s.host_id) : undefined;
    if (hr) list = list.filter(r => hr.includes(lc(r)));
    for (const rr of roomRulesFor(s)) if (rr.rooms.length) list = list.filter(r => rr.rooms.some(x => lc(x) === lc(r)));
    const first = [
      ...rules.hostRooms.filter(h => lc(h.host) === lc(s.host_name)).map(h => h.room),
      ...roomRulesFor(s).map(r => r.prefer),
    ].map(lc).filter(Boolean);
    return [...list].sort((a, b) => (first.includes(lc(a)) ? first.indexOf(lc(a)) : 99) - (first.includes(lc(b)) ? first.indexOf(lc(b)) : 99));
  };
  // Hardest first within a day: fewest rooms to choose from.
  const roomQueue = order.filter(s => redo(s, 'room'))
    .map(s => ({ s, opts: allowedRooms(s) }))
    .sort((a, b) => a.s.date.localeCompare(b.s.date) || a.opts.length - b.opts.length || a.s.start_min - b.s.start_min);
  for (const { s, opts } of roomQueue) {
    const pick = opts.find(r => !busy(s, h => lc(h.room) === lc(r)));
    if (pick) held.get(s.id)!.room = pick;
    else warnings.push(`${label(s)}: no free room${opts.length < roomOrder.length ? ' it is allowed to use' : ''}.`);
  }

  /* ---- Rooms that don't need a phone or laptop ---- */
  // Streams there get none, and any already given are taken back so they're free for other streams.
  const bare = new Set(order.filter(s => { const r = held.get(s.id)!.room; return r && rules.noDeviceRooms?.some(x => lc(x) === lc(r)); }).map(s => s.id));
  for (const id of bare) { const h = held.get(id)!; h.phones = []; h.computer = ''; }

  /* ---- Shopee logins ---- */
  const loginOf = (brand: string) => {
    const g = rules.shopeeGroups.findIndex(gr => gr.some(b => lc(b) === lc(brand)));
    return g >= 0 ? 'group' + g : 'brand:' + lc(brand);
  };
  const onShopee = (s: AssignStream) => parsePlatforms(s.platform)?.has('shopee') ?? false;
  const flaggedLogin = new Set<string>();
  for (const s of order) {
    if (!onShopee(s)) continue;
    const other = live.find(o => o.id !== s.id && overlap(o, s) && onShopee(o) && loginOf(o.brand) === loginOf(s.brand));
    if (other) {
      const k = [s.id, other.id].sort().join('-');
      if (!flaggedLogin.has(k)) {
        flaggedLogin.add(k);
        warnings.push(`${label(s)}: shares a Shopee login with ${other.brand} at the same time, and only one can be logged in.`);
      }
    }
  }

  /* ---- Brand device preferences ---- */
  const brandRule = (s: AssignStream) => rules.brandDevices?.find(r => r.choices.length && r.brands.some(b => sameBrand(b, s.brand))
    && (!r.platform || (parsePlatforms(s.platform) || new Set(['tiktok'])).has(r.platform)));
  const laptopBusy = (s: AssignStream, l: string) => busy(s, h => lc(h.computer) === lc(l));
  // Devices kept for some brands: "reserved" for a stream of any other brand.
  const keepRules = (rules.brandDevices || []).filter(r => r.keep !== false);
  const reserved = (s: AssignStream, kind: 'phone' | 'laptop', name: string) => {
    const by = keepRules.filter(r => r.choices.some(c => lc(c[kind]) === lc(name)));
    return by.length > 0 && !by.some(r => r.brands.some(b => sameBrand(b, s.brand)));
  };

  /* ---- Phones ---- */
  const phoneQueue = order.filter(s => redo(s, 'phone') && !bare.has(s.id));
  for (const s of phoneQueue) {
    const pf = parsePlatforms(s.platform) || new Set(['tiktok']);
    const need = (['tiktok', 'shopee'] as const).filter(p => pf.has(p));
    const got: string[] = [];
    const br = brandRule(s);
    let brUsed = false;
    for (const platform of need) {
      // A brand preference: its first phone that's free, with its laptop free too (or no laptop named).
      if (br && !brUsed && (!br.platform || br.platform === platform)) {
        brUsed = true;
        // Try each choice in order; a laptop-only choice that's free means "pick the phone as usual".
        let chosen = '';
        for (const c of br.choices) {
          if (c.laptop && laptopBusy(s, c.laptop)) continue;
          if (!c.phone) break;
          const p = phoneNames.get(lc(c.phone));
          if (p && !got.includes(p) && !busy(s, h => h.phones.some(x => lc(x) === lc(p)))) { chosen = p; break; }
        }
        if (chosen) { got.push(chosen); continue; }
      }
      const hasLogins = (r: PhoneRule) => r.tiktokBrands != null || r.shopeeBrands != null;
      const can = (r: PhoneRule) => hasLogins(r)
        ? loggedIn(platform === 'tiktok' ? r.tiktokBrands : r.shopeeBrands, s.brand)
        : r.brands.some(b => lc(b) === lc(s.brand)) || platform === 'tiktok' || r.shopee;
      const free = (p: string) => !got.includes(p) && !busy(s, h => h.phones.some(x => lc(x) === lc(p)));
      const mineOf = (r: PhoneRule) => r.brands.some(b => lc(b) === lc(s.brand)) || loggedIn(r.tiktokBrands, s.brand) || loggedIn(r.shopeeBrands, s.brand);
      let cands = phoneOrder.filter(p => { const r = phoneRule(p); return free(p) && !(r.only && !mineOf(r)) && can(r); });
      // Nothing free that's logged in: hand out another free phone and say it needs logging in.
      let needsLogin = false;
      if (!cands.length) {
        cands = phoneOrder.filter(p => { const r = phoneRule(p); return free(p) && !r.only && hasLogins(r); });
        needsLogin = cands.length > 0;
      }
      // Same Shopee login earlier that day: keep it on that phone so nobody has to log in again.
      const sameLogin = platform === 'shopee'
        ? live.filter(o => o.date === s.date && o.end_min <= s.start_min && onShopee(o) && loginOf(o.brand) === loginOf(s.brand))
          .sort((a, b) => b.end_min - a.end_min).flatMap(o => held.get(o.id)!.phones)
        : [];
      const score = (p: string) => {
        const r = phoneRule(p);
        let v = 0;
        if (r.brands.some(b => lc(b) === lc(s.brand)) || loggedIn(platform === 'tiktok' ? r.tiktokBrands : r.shopeeBrands, s.brand)) v += 100;
        if (r.lastResort) v -= 80;
        if (reserved(s, 'phone', p)) v -= 60;
        if (sameLogin.some(x => lc(x) === lc(p))) v += 150;
        // TikTok needs its laptop for OBS: prefer a phone whose paired laptop is free.
        if (platform === 'tiktok' && r.laptop && !reserved(s, 'laptop', r.laptop) && !busy(s, h => lc(h.computer) === lc(r.laptop))) v += 20;
        // Keep the phones reserved for one brand for that brand.
        if (r.only) v -= 5;
        return v - phoneOrder.indexOf(p) * 0.01;
      };
      const pick = cands.sort((a, b) => score(b) - score(a))[0];
      if (pick) {
        got.push(pick);
        if (needsLogin) warnings.push(`${label(s)}: ${pick} isn’t logged in to ${s.brand}’s ${platform === 'tiktok' ? 'TikTok' : 'Shopee'} (no phone logged in to it was free). Log it in before the stream.`);
      } else warnings.push(`${label(s)}: no free phone for ${platform === 'tiktok' ? 'TikTok' : 'Shopee'}.`);
    }
    held.get(s.id)!.phones = got;
  }

  /* ---- Laptops ---- */
  const pairedLaptops = rules.phones.map(r => r.laptop).filter(Boolean);
  // Spare laptops (e.g. the Chromebook) go last: every other laptop free at the time is tried first.
  // No spare laptops set: a Chromebook counts as the spare, so the Macbooks are always tried first.
  const spareList = rules.spareLaptops.length ? rules.spareLaptops : input.laptops.filter(l => /chrome\s*book/i.test(l));
  const spare = new Set(spareList.map(lc));
  const laptopOrder = [...new Set([...pairedLaptops, ...input.laptops].filter(l => !spare.has(lc(l))).concat(spareList)
    .map(l => laptopNames.get(lc(l))).filter(Boolean) as string[])];
  for (const s of order.filter(x => redo(x, 'computer') && !bare.has(x.id))) {
    const phones = held.get(s.id)!.phones;
    const free = (l: string) => !busy(s, h => lc(h.computer) === lc(l));
    const pf = parsePlatforms(s.platform) || new Set(['tiktok']);
    const lrule = (l: string) => rules.laptopLogins?.find(x => lc(x.laptop) === lc(l));
    // A laptop with logins set must be logged in to the brand (TikTok when the stream is on TikTok, else Shopee).
    const ok = (l: string) => { const r = lrule(l); return !r || loggedIn(pf.has('tiktok') ? r.tiktokBrands : r.shopeeBrands, s.brand); };
    const own = (phones.map(p => phoneRule(p).laptop).map(l => laptopNames.get(lc(l))).filter(Boolean) as string[]).filter(l => ok(l) && !reserved(s, 'laptop', l));
    // Laptops kept for other brands come after the other Macbooks but before the spare laptops (Chromebook),
    // unless a stream of those brands at the same time still needs one: then they go last.
    const res = (l: string) => reserved(s, 'laptop', l);
    const wantedElsewhere = (l: string) => live.some(o => o.id !== s.id && o.target && overlap(o, s) && !held.get(o.id)!.computer
      && !!brandRule(o)?.choices.some(c => lc(c.laptop) === lc(l)));
    const isSpare = (l: string) => spare.has(lc(l));
    const lo = [...laptopOrder.filter(l => !isSpare(l) && !res(l)), ...laptopOrder.filter(l => !isSpare(l) && res(l) && !wantedElsewhere(l)),
      ...laptopOrder.filter(l => isSpare(l) && !res(l)), ...laptopOrder.filter(l => res(l) && (isSpare(l) || wantedElsewhere(l)))];
    // A paired laptop that belongs to a phone in use elsewhere at the time is left for that phone.
    const claimed = (l: string) => live.some(o => o.id !== s.id && overlap(o, s) &&
      held.get(o.id)!.phones.some(p => lc(phoneRule(p).laptop) === lc(l)) && !held.get(o.id)!.computer);
    // A brand preference: the first choice whose laptop is free (and whose phone, if named, is this stream's).
    const br = brandRule(s);
    const wanted = br?.choices.map(c => (!c.phone || phones.some(p => lc(p) === lc(c.phone))) ? laptopNames.get(lc(c.laptop)) : undefined)
      .find(l => l && free(l) && !claimed(l));
    const pick = wanted || own.find(free) || lo.find(l => free(l) && ok(l) && !claimed(l)) || lo.find(l => free(l) && ok(l))
      || lo.find(l => free(l) && !claimed(l)) || lo.find(free);
    if (pick && !ok(pick)) warnings.push(`${label(s)}: ${pick} isn’t logged in to ${s.brand}’s ${pf.has('tiktok') ? 'TikTok' : 'Shopee'} (no laptop logged in to it was free). Log it in before the stream.`);
    if (pick) held.get(s.id)!.computer = pick;
    else warnings.push(`${label(s)}: no free laptop.`);
  }

  const changes: AssignChange[] = [];
  for (const s of order) {
    const h = held.get(s.id)!, c: AssignChange = { id: s.id };
    const phone = h.phones.join(', ');
    if ((redo(s, 'phone') || bare.has(s.id)) && phone !== s.phone) c.phone = phone;
    if ((redo(s, 'computer') || bare.has(s.id)) && h.computer !== s.computer) c.computer = h.computer;
    if (redo(s, 'room') && h.room !== s.room) c.room = h.room;
    if (Object.keys(c).length > 1) changes.push(c);
  }
  return { changes, warnings };
}

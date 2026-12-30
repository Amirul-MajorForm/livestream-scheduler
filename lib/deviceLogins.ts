import { sameBrand, type DeviceRules, type PhoneRule, type LaptopRule } from './autoAssign';

/**
 * The studio's phone & laptop login list (which TikTok / Shopee accounts each device is logged in
 * to), as sent by the ops team in Dec 2026. Passcodes are deliberately not kept here.
 * Brand names are as written on the list; they're matched to the app's brands when applied.
 */
interface Row { no: number; laptop?: boolean; model: string; colour: string; tiktok: string[]; shopee: string[]; note: string;
  only?: boolean; lastResort?: boolean; pairedLaptop?: number; colourWords: string[] }
export const LOGIN_LIST: Row[] = [
  { no: 1, model: 'iPhone XR', colour: 'Black', tiktok: ['Oatside', 'Zenyum', 'The Ordinary'], shopee: ['Dettol', 'Durex', 'Blackmores'], note: 'Last resort: battery dying', lastResort: true, colourWords: ['black'] },
  { no: 2, model: 'iPhone XR', colour: 'Penguin', tiktok: ['Oatside'], shopee: ['Oatside'], note: 'Exclusively for Oatside', only: true, colourWords: ['penguin'] },
  { no: 3, model: 'iPhone 14', colour: 'Purple', tiktok: ['Dettol', 'Durex', 'The Ordinary', 'Sebamed'], shopee: ['Blackmores', 'Mentholatum'], note: 'OBS / TikTok LIVE Studio with laptop 10 (pink)', pairedLaptop: 10, colourWords: ['purple'] },
  { no: 4, model: 'iPhone 14', colour: 'Blue', tiktok: ['Blackmores', 'Mentholatum', 'Dettol', 'MOOM', 'Lycocelle'], shopee: ['Blackmores', 'Lycocelle'], note: '', colourWords: ['blue'] },
  { no: 5, model: 'iPhone 13 Pro Max', colour: 'Silver', tiktok: ['Blackmores', 'Sebamed', 'MOOM', 'Lycocelle'], shopee: ['Blackmores', 'The Ordinary SG', 'Sebamed', 'Lycocelle'], note: 'OBS / TikTok LIVE Studio with laptop 9 (citrus)', pairedLaptop: 9, colourWords: [] },
  { no: 6, model: 'iPhone 14 Plus', colour: 'Starlight', tiktok: ['Blackmores', 'Dettol', 'Mentholatum', 'MOOM', 'Lycocelle'], shopee: ['The Ordinary MY', 'The Ordinary SG', 'Mentholatum', 'Sebamed', 'Lycocelle'], note: 'OBS / TikTok LIVE Studio with laptop 8 (silver)', pairedLaptop: 8, colourWords: ['starlight'] },
  { no: 8, laptop: true, model: 'MacBook Air', colour: 'Silver', tiktok: ['The Ordinary', 'Blackmores', 'Dettol', 'Oatside', 'Sebamed', 'Mentholatum', 'Lycocelle'],
    shopee: ['The Ordinary', 'Blackmores', 'SKP', 'SHD', 'Dettol', 'Durex', 'Oatside', 'Sebamed', 'Mentholatum'], note: 'Linked to phone 6. To be added: Lycocelle', colourWords: ['silver'] },
  { no: 10, laptop: true, model: 'MacBook Neo', colour: 'Blush Pink', tiktok: ['Blackmores', 'Dettol', 'Oatside', 'Sebamed', 'Mentholatum', 'Shiseido', 'Schwarzkopf', 'Lycocelle'],
    shopee: ['The Ordinary', 'Blackmores', 'Dettol', 'Sebamed', 'Mentholatum', 'Shiseido', 'Schwarzkopf'], note: 'Linked to phone 3. The Ordinary TikTok still to be set up. To be added: Lycocelle', colourWords: ['pink', 'blush'] },
  // Laptop 9 (citrus) is paired with phone 5 but wasn't on the list: its logins are left as they are.
];

const lc = (x: string) => x.trim().toLowerCase();
/** A device in the app's list by its number ("Phone 3", "Laptop 8") or, for laptops, its colour ("Pink Macbook"). */
function findDevice(names: string[], no: number, words: string[]) {
  const byNo = names.find(n => new RegExp(`(^|\\D)${no}(\\D|$)`).test(n));
  return byNo || names.find(n => words.some(w => lc(n).includes(w))) || '';
}
/** List names -> the app's brand names (unknown ones, e.g. a brand no longer streamed, are kept as written). */
const toBrands = (list: string[], brands: string[]) => [...new Set(list.map(x => brands.find(b => sameBrand(b, x)) || x))];

/**
 * Puts the login list into the rules: each phone's and laptop's logins, model and notes, phone 2 only
 * for Oatside, phone 1 last resort, and the phone-laptop pairs. Everything else (phone order, rooms,
 * spare laptops, shared Shopee logins) stays as it is.
 */
export function applyLoginList(rules: DeviceRules, phones: string[], laptops: string[], brands: string[]) {
  const missing: string[] = [];
  const out: DeviceRules = { ...rules, phones: [...rules.phones], laptopLogins: [...(rules.laptopLogins || [])] };
  const laptopFor = (no: number) => {
    const row = LOGIN_LIST.find(r => r.laptop && r.no === no);
    return findDevice(laptops, no, row?.colourWords || (no === 9 ? ['citrus'] : []));
  };
  for (const r of LOGIN_LIST) {
    const tiktok = toBrands(r.tiktok, brands), shopee = toBrands(r.shopee, brands);
    if (r.laptop) {
      const name = findDevice(laptops, r.no, r.colourWords);
      if (!name) { missing.push(`laptop ${r.no} (${r.colour})`); continue; }
      const rule: LaptopRule = { laptop: name, tiktokBrands: tiktok, shopeeBrands: shopee, model: `${r.model} · ${r.colour}`, note: r.note };
      const i = out.laptopLogins!.findIndex(x => lc(x.laptop) === lc(name));
      if (i >= 0) out.laptopLogins![i] = rule; else out.laptopLogins!.push(rule);
      continue;
    }
    const name = findDevice(phones, r.no, []);
    if (!name) { missing.push(`phone ${r.no}`); continue; }
    const i = out.phones.findIndex(p => lc(p.phone) === lc(name));
    const prev: PhoneRule = i >= 0 ? out.phones[i] : { phone: name, laptop: '', brands: [], only: false, shopee: false };
    const rule: PhoneRule = { ...prev, phone: name, tiktokBrands: tiktok, shopeeBrands: shopee, brands: [...new Set([...tiktok, ...shopee])],
      only: !!r.only, lastResort: !!r.lastResort, model: `${r.model} · ${r.colour}`, note: r.note,
      laptop: r.pairedLaptop ? (laptopFor(r.pairedLaptop) || prev.laptop) : prev.laptop };
    if (i >= 0) out.phones[i] = rule; else out.phones.push(rule);
  }
  return { rules: out, missing };
}

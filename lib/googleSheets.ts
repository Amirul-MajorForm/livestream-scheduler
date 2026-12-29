import 'server-only';
import { SignJWT, importPKCS8 } from 'jose';
import { key } from './googleCalendar';

/**
 * Google Sheets through the app's service account (GOOGLE_SERVICE_ACCOUNT_JSON), signed in as the
 * service account itself: a partner sheet must be shared with its address (as Editor), and the
 * Google Sheets API must be turned on for the service account's Google Cloud project.
 * Set SHEETS_IMPERSONATE to an address instead to act as that user (needs domain-wide delegation
 * with the spreadsheets scope).
 */
const SCOPE = 'https://www.googleapis.com/auth/spreadsheets';
const API = process.env.SHEETS_API_BASE || 'https://sheets.googleapis.com/v4/spreadsheets';

export const sheetsAccount = () => (process.env.SHEETS_IMPERSONATE || '').trim() || key()?.client_email || '';
export const sheetsConfigured = () => !!key();

let cached: { token: string; exp: number } | null = null;
async function token() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const k = key();
  if (!k) throw new Error('Google isn’t set up (GOOGLE_SERVICE_ACCOUNT_JSON is missing).');
  const aud = k.token_uri || 'https://oauth2.googleapis.com/token';
  let jwt = new SignJWT({ scope: SCOPE }).setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(k.client_email).setAudience(aud).setIssuedAt().setExpirationTime('1h');
  const as = (process.env.SHEETS_IMPERSONATE || '').trim();
  if (as) jwt = jwt.setSubject(as);
  const res = await fetch(aud, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion: await jwt.sign(await importPKCS8(k.private_key, 'RS256')) }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google sign-in failed: ${body.error_description || body.error || res.status}`);
  cached = { token: body.access_token, exp: Date.now() + (body.expires_in || 3600) * 1000 };
  return cached.token;
}

async function call(path: string, init?: { method?: string; body?: unknown }) {
  const res = await fetch(API + path, {
    method: init?.method || 'GET', headers: { authorization: 'Bearer ' + (await token()), 'content-type': 'application/json' },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  const out = await res.json().catch(() => ({}));
  if (!res.ok) {
    const msg = out?.error?.message || `Google Sheets error ${res.status}`;
    if (res.status === 403 && /has not been used|disabled/i.test(msg)) throw new Error('The Google Sheets API is turned off for the app’s Google Cloud project. Turn it on, then try again.');
    if (res.status === 403 || res.status === 404) throw new Error(`The app can’t open that sheet. Share it with ${sheetsAccount()} as Editor, then try again. (${msg})`);
    throw new Error(msg);
  }
  return out;
}

const q = (o: Record<string, string>) => new URLSearchParams(o).toString();
const a1 = (tab: string) => `'${tab.replace(/'/g, "''")}'`;

/** The spreadsheet's title and tabs (with their grid id and size). */
export async function sheetInfo(id: string): Promise<{ title: string; tabs: { title: string; sheetId: number; rows: number; cols: number }[] }> {
  const out = await call(`/${encodeURIComponent(id)}?${q({ fields: 'properties.title,sheets.properties(title,sheetId,gridProperties)' })}`);
  return { title: out.properties?.title || '', tabs: (out.sheets || []).map((s: { properties: { title: string; sheetId: number; gridProperties?: { rowCount?: number; columnCount?: number } } }) => ({
    title: s.properties.title, sheetId: s.properties.sheetId, rows: s.properties.gridProperties?.rowCount || 0, cols: s.properties.gridProperties?.columnCount || 0 })) };
}

/** A tab's cells, unformatted (dates as serial numbers) or as formulas. */
export async function readTab(id: string, tab: string, render: 'UNFORMATTED_VALUE' | 'FORMULA') {
  const out = await call(`/${encodeURIComponent(id)}/values/${encodeURIComponent(a1(tab))}?${q({ valueRenderOption: render, dateTimeRenderOption: 'SERIAL_NUMBER' })}`);
  return (out.values || []) as (string | number | boolean)[][];
}

export const batchUpdate = (id: string, requests: unknown[]) => call(`/${encodeURIComponent(id)}:batchUpdate`, { method: 'POST', body: { requests } });

/** Writes cells as if typed (dates and times become real dates and times). */
export const writeCells = (id: string, data: { range: string; values: unknown[][] }[]) =>
  call(`/${encodeURIComponent(id)}/values:batchUpdate`, { method: 'POST', body: { valueInputOption: 'USER_ENTERED', data } });

/** 0-based row/col -> 'Tab'!B5 */
export function cellRef(tab: string, row: number, col: number) {
  let c = col + 1, s = '';
  while (c > 0) { const m = (c - 1) % 26; s = String.fromCharCode(65 + m) + s; c = Math.floor((c - 1) / 26); }
  return `${a1(tab)}!${s}${row + 1}`;
}

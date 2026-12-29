import 'server-only';
import { SignJWT, importPKCS8 } from 'jose';

/**
 * Google Calendar through a service account with domain-wide delegation, acting as the sending
 * account (GCAL_SENDER, e.g. live@majorform.co). Events go on that account's calendar and Google
 * emails the guests (hosts) the invite, updates and cancellations.
 *
 * Env: GOOGLE_SERVICE_ACCOUNT_JSON (the key file's JSON, or the same base64-encoded),
 *      GCAL_SENDER (default live@majorform.co), GCAL_CALENDAR_ID (default "primary").
 */
const SCOPE = 'https://www.googleapis.com/auth/calendar.events';
const API = process.env.GCAL_API_BASE || 'https://www.googleapis.com/calendar/v3';

export const gcalSender = () => process.env.GCAL_SENDER || 'live@majorform.co';
/** The calendar new invites go on (e.g. the shared Livestream 2.0 calendar); 'primary' = the sender's own. */
export const calendarId = () => (process.env.GCAL_CALENDAR_ID || '').trim() || 'primary';

export function key(): { client_email: string; private_key: string; token_uri?: string } | null {
  const raw = (process.env.GOOGLE_SERVICE_ACCOUNT_JSON || '').trim();
  if (!raw) return null;
  try { return JSON.parse(raw.startsWith('{') ? raw : Buffer.from(raw, 'base64').toString('utf8')); } catch { return null; }
}
export const gcalConfigured = () => !!key();

let cached: { token: string; exp: number } | null = null;
async function token() {
  if (cached && cached.exp > Date.now() + 60_000) return cached.token;
  const k = key();
  if (!k) throw new Error('Google Calendar is not set up (GOOGLE_SERVICE_ACCOUNT_JSON is missing or not valid JSON).');
  const aud = k.token_uri || 'https://oauth2.googleapis.com/token';
  const assertion = await new SignJWT({ scope: SCOPE })
    .setProtectedHeader({ alg: 'RS256', typ: 'JWT' })
    .setIssuer(k.client_email).setSubject(gcalSender()).setAudience(aud)
    .setIssuedAt().setExpirationTime('1h')
    .sign(await importPKCS8(k.private_key, 'RS256'));
  const res = await fetch(aud, {
    method: 'POST', headers: { 'content-type': 'application/x-www-form-urlencoded' },
    body: new URLSearchParams({ grant_type: 'urn:ietf:params:oauth:grant-type:jwt-bearer', assertion }),
  });
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google sign-in failed: ${body.error_description || body.error || res.status}. Check the domain-wide delegation for ${gcalSender()}.`);
  cached = { token: body.access_token, exp: Date.now() + (body.expires_in || 3600) * 1000 };
  return cached.token;
}

async function call(method: string, path: string, body?: unknown, cal = calendarId()) {
  const res = await fetch(`${API}/calendars/${encodeURIComponent(cal || 'primary')}${path}`, {
    method, headers: { authorization: 'Bearer ' + (await token()), 'content-type': 'application/json' },
    body: body ? JSON.stringify(body) : undefined,
  });
  if (res.status === 204) return null;
  const out = await res.json().catch(() => ({}));
  if (!res.ok) { const e = new Error(out?.error?.message || `Google Calendar error ${res.status}`) as Error & { status: number }; e.status = res.status; throw e; }
  return out;
}

// New invites and cancellations email the guests (sendUpdates=all). Changes to an existing invite
// are quiet (sendUpdates=none): Google updates the event in each guest's calendar without an email.
// Pass notify when the guest list changed, so a newly added host receives the invite.
export const gcal = {
  check: () => call('GET', ''),
  insert: (event: unknown) => call('POST', '/events?sendUpdates=all', event) as Promise<{ id: string }>,
  patch: (id: string, event: unknown, notify = false, cal?: string) => call('PATCH', `/events/${encodeURIComponent(id)}?sendUpdates=${notify ? 'all' : 'none'}`, event, cal),
  remove: (id: string, cal?: string) => call('DELETE', `/events/${encodeURIComponent(id)}?sendUpdates=all`, undefined, cal),
  /** Moves an event (guests and all) to another calendar, without emailing anyone. */
  move: (id: string, from: string, to = calendarId()) =>
    call('POST', `/events/${encodeURIComponent(id)}/move?destination=${encodeURIComponent(to)}&sendUpdates=none`, undefined, from),
};

import 'server-only';
import { one } from './db';

/** Requests approved after the cutoff let the host edit for this long. */
export const UNLOCK_DAYS = 3;

/** Today's date in Singapore, e.g. 2026-12-09. */
export const todaySG = () => new Date().toLocaleDateString('en-CA', { timeZone: process.env.APP_TIMEZONE || 'Asia/Singapore' });

export const cutoffOf = (m: { availability_cutoff?: unknown }) => m.availability_cutoff ? String(m.availability_cutoff).slice(0, 10) : null;

/** Closed to hosts: locked by ops, or past the cutoff date. */
export function closedForHosts(m: { availability_open: boolean; availability_cutoff?: unknown }) {
  const c = cutoffOf(m);
  if (!m.availability_open) return 'locked' as const;
  if (c && todaySG() > c) return 'cutoff' as const;
  return null;
}

/**
 * Whether a host may change their own availability for a month now, and the latest change request
 * they made (so the page can show "request sent", "approved until…" or "declined").
 */
export async function hostAccess(m: { id: number; availability_open: boolean; availability_cutoff?: unknown }, hostId: number) {
  const closed = closedForHosts(m);
  const request = await one(`SELECT id, status, reason, at, until, decided_by FROM availability_requests
    WHERE month_id = $1 AND host_id = $2 ORDER BY at DESC LIMIT 1`, [m.id, hostId]);
  const unlocked = !!request && request.status === 'approved' && request.until && new Date(request.until) > new Date();
  return { canEdit: !closed || unlocked, closed, unlocked, cutoff: cutoffOf(m), request };
}

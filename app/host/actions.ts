'use server';

import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { requireHost } from '@/lib/auth';
import { one, query } from '@/lib/db';
import { logActivity } from '@/lib/activity';
import { hostAccess } from '@/lib/availabilityAccess';

/** A host asks ops to let them change their availability after the cutoff (or while it's locked). */
export async function requestAvailabilityChange(f: FormData) {
  const user = await requireHost();
  const monthId = Number(f.get('monthId'));
  const reason = String(f.get('reason') || '').trim().slice(0, 500);
  const m = await one('SELECT * FROM months WHERE id = $1', [monthId]);
  const back = (msg: string, kind = 'ok') => redirect(`/host?m=${monthId}&tab=availability&${kind}=${encodeURIComponent(msg)}`);
  if (!m) back('Month not found', 'bad');
  const access = await hostAccess(m as any, user.hostId);
  if (access.canEdit) back('You can already change your availability for this month.');
  if (access.request?.status === 'pending') back('Your request is already with the ops team.');
  await query('INSERT INTO availability_requests (month_id, host_id, reason) VALUES ($1, $2, $3)', [monthId, user.hostId, reason]);
  const host = await one('SELECT name FROM hosts WHERE id = $1', [user.hostId]);
  await logActivity(`/admin/months/${monthId}`, `${host?.name} asked to change their availability` + (reason ? `: "${reason}"` : ''), user.email);
  revalidatePath('/admin');
  back('Request sent. You’ll be able to make changes here once the ops team approves it.');
}

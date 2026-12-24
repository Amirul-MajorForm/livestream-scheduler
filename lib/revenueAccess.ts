import 'server-only';
import { notFound } from 'next/navigation';
import { getSetting } from './settings';
import { requireAdmin } from './auth';

/** Emails allowed to see Revenue & profit (setting 'revenue_viewers'). */
export async function revenueViewers(): Promise<string[]> {
  return (await getSetting<string[]>('revenue_viewers', [])).value.map(e => e.trim().toLowerCase()).filter(Boolean);
}
export async function canSeeRevenue(email: string) {
  return (await revenueViewers()).includes(email.trim().toLowerCase());
}
/** For the revenue page and its actions: anyone else gets a plain 404, so the page doesn't reveal it exists. */
export async function requireRevenueViewer() {
  const user = await requireAdmin();
  if (!(await canSeeRevenue(user.email))) notFound();
  return user;
}

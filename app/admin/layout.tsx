import { requireAdmin } from '@/lib/auth';
import AppShell from '@/components/AppShell';
import { canSeeRevenue } from '@/lib/revenueAccess';

export const dynamic = 'force-dynamic';

export default async function AdminLayout({ children }: { children: React.ReactNode }) {
  const user = await requireAdmin();
  const revenue = await canSeeRevenue(user.email);
  return (
    <AppShell user={user} links={[
      { href: '/admin', label: 'Home', icon: 'home', exact: true },
      { href: '/admin/months', label: 'Months', icon: 'calendar', group: 'Scheduling' },
      { href: '/admin/hosts', label: 'Hosts', icon: 'users', group: 'Scheduling' },
      { href: '/admin/rates', label: 'Payment rates', icon: 'dollar', group: 'Payments' },
      { href: '/admin/payments', label: 'Host payments', icon: 'wallet', group: 'Payments' },
      { href: '/admin/analysis', label: 'Analysis', icon: 'chart', group: 'Reports' },
      ...(revenue ? [{ href: '/admin/revenue', label: 'Revenue & profit', icon: 'dollar' as const, group: 'Reports' }] : []),
      { href: '/admin/settings', label: 'Brands, rooms & team', icon: 'layers', group: 'Setup' },
      { href: '/admin/rules', label: 'Planning rules', icon: 'sliders', group: 'Setup' },
      { href: '/admin/import', label: 'Import', icon: 'upload', group: 'Setup' },
    ]}>
      {children}
    </AppShell>
  );
}

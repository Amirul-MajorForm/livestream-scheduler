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
      { href: '/admin/months', label: 'Months', icon: 'calendar' },
      { href: '/admin/hosts', label: 'Hosts', icon: 'users' },
      { href: '/admin/settings', label: 'Brands, rooms & team', icon: 'layers' },
      { href: '/admin/rules', label: 'Planning rules', icon: 'sliders' },
      { href: '/admin/rates', label: 'Payment rates', icon: 'dollar' },
      { href: '/admin/payments', label: 'Host payments', icon: 'wallet' },
      { href: '/admin/analysis', label: 'Analysis', icon: 'chart' },
      ...(revenue ? [{ href: '/admin/revenue', label: 'Revenue & profit', icon: 'dollar' as const }] : []),
      { href: '/admin/import', label: 'Import', icon: 'upload' },
    ]}>
      {children}
    </AppShell>
  );
}

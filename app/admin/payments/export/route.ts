import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { paymentMonths, loadPayLines, addLine, emptyTotals, type PayTotals } from '@/lib/hostPayments';
import { monthLabel } from '@/lib/data';

const csv = (v: unknown) => { const t = String(v ?? ''); return /[",\n]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; };

/** Host payments for one month as CSV: one row per host and brand, plus each host's total. ?detail=1 gives one row per stream. */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user || user.role !== 'admin') return new NextResponse('Not allowed', { status: 403 });
  const url = new URL(req.url);
  const months = await paymentMonths();
  const m = months.find(x => `${x.year}-${x.month}` === url.searchParams.get('m')) ?? months[0];
  if (!m) return new NextResponse('No published months', { status: 404 });
  const today = new Date(Date.now() + 8 * 3600 * 1000).toISOString().slice(0, 10);
  const lines = await loadPayLines(m, today);
  const label = monthLabel(m.year, m.month);
  let out: string[];
  if (url.searchParams.get('detail') === '1') {
    out = [['Month', 'Host', 'Brand', 'Date', 'Start', 'End', 'Platform', 'Period', 'Co-hosts', 'Hours (share)', 'GMV (share)', 'Talent fee (share)', 'Status', 'Payment status', 'Exception'].join(',')];
    const hm = (n: number) => `${String(Math.floor(n / 60) % 24).padStart(2, '0')}:${String(n % 60).padStart(2, '0')}`;
    for (const l of lines) out.push([label, l.host, l.brand, l.date, hm(l.start_min), hm(l.end_min), l.platform, l.period, l.coHosts.join(' & '),
      l.hours.toFixed(2), l.gmv ?? '', l.fee ?? '', l.state, l.payStatus, l.exception ?? ''].map(csv).join(','));
  } else {
    out = [['Month', 'Host', 'Brand', 'Streams', 'Hours', 'GMV', 'Talent fee', 'Paid', 'Still to pay', 'Awaiting sales'].join(',')];
    const byHost = new Map<string, Map<string, PayTotals>>();
    for (const l of lines) {
      const hb = byHost.get(l.host) ?? new Map(); const t = hb.get(l.brand) ?? emptyTotals(); addLine(t, l); hb.set(l.brand, t); byHost.set(l.host, hb);
    }
    const row = (h: string, b: string, t: PayTotals) => [label, h, b, t.streams, t.hours.toFixed(2), t.gmv.toFixed(2), t.fee.toFixed(2), t.paid.toFixed(2), t.due.toFixed(2), t.awaiting].map(csv).join(',');
    for (const h of [...byHost.keys()].sort()) {
      const hb = byHost.get(h)!; const tot = emptyTotals();
      for (const b of [...hb.keys()].sort()) { const t = hb.get(b)!; out.push(row(h, b, t)); for (const k of Object.keys(tot) as (keyof PayTotals)[]) tot[k] += t[k]; }
      out.push(row(h, 'TOTAL', tot));
    }
  }
  return new NextResponse('\uFEFF' + out.join('\n'), { headers: {
    'Content-Type': 'text/csv; charset=utf-8',
    'Content-Disposition': `attachment; filename="host-payments-${m.year}-${String(m.month + 1).padStart(2, '0')}${url.searchParams.get('detail') === '1' ? '-streams' : ''}.csv"`,
  } });
}

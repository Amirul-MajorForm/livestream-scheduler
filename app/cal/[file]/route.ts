import { NextResponse } from 'next/server';
import { timingSafeEqual } from 'crypto';
import { calendarToken, teamCalendarIcs } from '@/lib/teamCalendar';

export const dynamic = 'force-dynamic';

/** Team calendar feed: /cal/team-<secret>.ics. No login (calendar apps can't log in); the secret is the key. */
export async function GET(req: Request, { params }: { params: Promise<{ file: string }> }) {
  const { file } = await params;
  const m = /^team-([A-Za-z0-9_-]+)\.ics$/.exec(file);
  const token = await calendarToken();
  const ok = m && m[1].length === token.length && timingSafeEqual(Buffer.from(m[1]), Buffer.from(token));
  if (!ok) return new NextResponse('Not found', { status: 404 });
  const proto = req.headers.get('x-forwarded-proto') || 'https';
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host') || '';
  const body = await teamCalendarIcs(`${proto}://${host}`);
  return new NextResponse(body, {
    headers: {
      'content-type': 'text/calendar; charset=utf-8',
      'content-disposition': 'inline; filename="majorform-livestreams.ics"',
      'cache-control': 'no-store',
    },
  });
}

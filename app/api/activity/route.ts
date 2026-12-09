import { NextResponse } from 'next/server';
import { getUser } from '@/lib/auth';
import { pageActivity } from '@/lib/activity';

/** The change history for one admin page (admins only). */
export async function GET(req: Request) {
  const user = await getUser();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const page = new URL(req.url).searchParams.get('page') || '';
  const rows = await pageActivity(page, 50);
  return NextResponse.json({ rows: rows.map(r => ({ at: new Date(r.at).toISOString(), author: r.author, detail: r.detail })) });
}

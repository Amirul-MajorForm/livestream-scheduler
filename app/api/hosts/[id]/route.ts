import { NextResponse } from 'next/server';
import { revalidatePath } from 'next/cache';
import { getUser } from '@/lib/auth';
import { query, one } from '@/lib/db';
import { parsePctInput } from '@/lib/format';

/**
 * Ops only: quick edits from the Hosts grid.
 * Body { brandId, level: 'preferred' | 'regular' | 'excluded' } sets one brand preference;
 * body { active: boolean } switches the host on or off for scheduling;
 * body { maxStreams, maxBrandPct } sets the monthly cap and max share of one brand ("40%" or 0.4);
 * body { rooms: string[] } sets the rooms the host can use (all rooms is stored as "no limit").
 */
export async function PATCH(req: Request, { params }: { params: Promise<{ id: string }> }) {
  const user = await getUser();
  if (!user || user.role !== 'admin') return NextResponse.json({ error: 'Not allowed' }, { status: 403 });
  const hostId = Number((await params).id);
  const body = await req.json().catch(() => null);
  const host = await one('SELECT id FROM hosts WHERE id = $1', [hostId]);
  if (!host || !body) return NextResponse.json({ error: 'Host not found' }, { status: 404 });

  if (typeof body.active === 'boolean') {
    await query('UPDATE hosts SET active = $2 WHERE id = $1', [hostId, body.active]);
  } else if ('maxStreams' in body || 'maxBrandPct' in body) {
    if ('maxStreams' in body) {
      const cap = Number(body.maxStreams);
      if (body.maxStreams === '' || body.maxStreams == null || !Number.isInteger(cap) || cap < 0) return NextResponse.json({ error: 'Max / month must be a whole number' }, { status: 400 });
      await query('UPDATE hosts SET max_streams_month = $2 WHERE id = $1', [hostId, cap]);
    }
    if ('maxBrandPct' in body) {
      const p = parsePctInput(String(body.maxBrandPct ?? ''));
      if (p == null || p <= 0) return NextResponse.json({ error: 'Max % per brand must be above 0%' }, { status: 400 });
      await query('UPDATE hosts SET max_brand_pct = $2 WHERE id = $1', [hostId, p]);
    }
  } else if (Array.isArray(body.rooms)) {
    const all = (await query('SELECT name FROM rooms')).map(r => r.name as string);
    const wanted = all.filter(r => body.rooms.some((x: unknown) => String(x).toLowerCase() === r.toLowerCase()));
    if (!wanted.length) return NextResponse.json({ error: 'Pick at least one room' }, { status: 400 });
    await query('UPDATE hosts SET allowed_rooms = $2 WHERE id = $1', [hostId, wanted.length === all.length ? null : wanted]);
  } else if (body.brandId && ['preferred', 'regular', 'excluded'].includes(body.level)) {
    const brand = await one('SELECT id FROM brands WHERE id = $1', [Number(body.brandId)]);
    if (!brand) return NextResponse.json({ error: 'Brand not found' }, { status: 404 });
    await query(`INSERT INTO host_brand_prefs(host_id, brand_id, level) VALUES ($1, $2, $3)
      ON CONFLICT (host_id, brand_id) DO UPDATE SET level = EXCLUDED.level`, [hostId, brand.id, body.level]);
  } else {
    return NextResponse.json({ error: 'Nothing to change' }, { status: 400 });
  }
  revalidatePath('/admin/hosts');
  revalidatePath(`/admin/hosts/${hostId}`);
  return NextResponse.json({ ok: true });
}

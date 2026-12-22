import 'server-only';
import { tx } from './db';

/** Swaps every string equal to `from` (ignoring case and outer spaces) for `to`, anywhere in a JSON value. */
export function replaceName(value: unknown, from: string, to: string): unknown {
  const f = from.trim().toLowerCase();
  const walk = (v: unknown): unknown =>
    typeof v === 'string' ? (v.trim().toLowerCase() === f ? to : v)
      : Array.isArray(v) ? v.map(walk)
        : v && typeof v === 'object' ? Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]))
          : v;
  return walk(value);
}

/** Stream keys are "date|start|brand|platform" with the brand in lower case. */
export function renameKey(key: string, from: string, to: string) {
  const p = key.split('|');
  if (p.length === 4 && p[2] === from.trim().toLowerCase()) p[2] = to.trim().toLowerCase();
  return p.join('|');
}

/** Renames a brand in one transaction. Returns how many scheduled streams changed. */
export async function renameBrandEverywhere(from: string, to: string, brandId: number) {
  const lf = from.trim().toLowerCase(), lt = to.trim().toLowerCase();
  return tx(async c => {
    await c.query('UPDATE brands SET name = $2 WHERE id = $1', [brandId, to]);
    const streams = await c.query('UPDATE scheduled_streams SET brand = $2 WHERE lower(trim(brand)) = $1', [lf, to]);
    await c.query('UPDATE stream_sales SET brand = $2 WHERE lower(trim(brand)) = $1', [lf, to]);
    await c.query('UPDATE rate_cards SET brand = $2 WHERE lower(trim(brand)) = $1', [lf, to]);
    // Keys that tie per-stream data to a stream.
    if (lf !== lt) {
      const re = `split_part(stream_key, '|', 1) || '|' || split_part(stream_key, '|', 2) || '|' || $2 || '|' || split_part(stream_key, '|', 4)`;
      for (const t of ['stream_comments', 'stream_history', 'stream_admins', 'stream_devices', 'calendar_invites'])
        await c.query(`UPDATE ${t} SET stream_key = ${re} WHERE split_part(stream_key, '|', 3) = $1`, [lf, lt]);
    }
    // Saved scheduler summaries (commitment lines name the brand) and planning rules (brands kept apart).
    const runs = await c.query('SELECT id, sections, warnings FROM schedule_runs');
    for (const r of runs.rows) {
      const sections = replaceName(r.sections, from, to), warnings = replaceName(r.warnings, from, to);
      if (JSON.stringify(sections) !== JSON.stringify(r.sections) || JSON.stringify(warnings) !== JSON.stringify(r.warnings))
        await c.query('UPDATE schedule_runs SET sections = $2, warnings = $3 WHERE id = $1', [r.id, JSON.stringify(sections), JSON.stringify(warnings)]);
    }
    const settings = await c.query('SELECT key, value FROM settings');
    for (const r of settings.rows) {
      const value = replaceName(r.value, from, to);
      if (JSON.stringify(value) !== JSON.stringify(r.value)) await c.query('UPDATE settings SET value = $2 WHERE key = $1', [r.key, JSON.stringify(value)]);
    }
    // Hosts' "what changed since you last looked" snapshots are keyed by stream key and show the brand.
    const seen = await c.query('SELECT host_id, month_id, snapshot FROM host_seen_streams');
    for (const r of seen.rows) {
      const snap = r.snapshot as Record<string, { label?: string }> | null;
      if (!snap) continue;
      let changed = false;
      const next = Object.fromEntries(Object.entries(snap).map(([k, v]) => {
        const nk = renameKey(k, from, to);
        if (nk === k) return [k, v];
        changed = true;
        return [nk, v && typeof v === 'object' && typeof v.label === 'string' ? { ...v, label: v.label.replace(new RegExp(`\\b${from.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}\\b`, 'i'), to) } : v];
      }));
      if (changed) await c.query('UPDATE host_seen_streams SET snapshot = $3 WHERE host_id = $1 AND month_id = $2', [r.host_id, r.month_id, JSON.stringify(next)]);
    }
    return streams.rowCount || 0;
  });
}

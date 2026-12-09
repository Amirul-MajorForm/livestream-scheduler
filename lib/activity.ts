import 'server-only';
import { query } from './db';

/** Pages are logged by path only (no query string or #hash), e.g. /admin/months/3. */
export const pageKey = (path: string) => path.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';

export async function logActivity(page: string, detail: string, author: string) {
  if (!detail.trim()) return;
  await query('INSERT INTO activity_log (page, detail, author) VALUES ($1, $2, $3)', [pageKey(page), detail.slice(0, 500), author]);
}

export async function pageActivity(page: string, limit = 30) {
  return query('SELECT at, author, detail FROM activity_log WHERE page = $1 ORDER BY at DESC, id DESC LIMIT $2', [pageKey(page), limit]);
}

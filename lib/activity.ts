import 'server-only';
import { query } from './db';

/** Pages are logged by path only (no query string or #hash), e.g. /admin/months/3. */
export const pageKey = (path: string) => path.split('#')[0].split('?')[0].replace(/\/+$/, '') || '/';

export async function logActivity(page: string, detail: string, author: string) {
  if (!detail.trim()) return;
  await query('INSERT INTO activity_log (page, detail, author) VALUES ($1, $2, $3)', [pageKey(page), detail.slice(0, 500), author]);
}

export async function pageActivity(page: string, limit = 30) {
  // Show people by their name (Account page / ops team), not their login email.
  return query(`SELECT a.at, a.detail,
      COALESCE(NULLIF(u.name, '') || substr(a.author, length(split_part(a.author, ' ', 1)) + 1), a.author) AS author
    FROM activity_log a LEFT JOIN users u ON lower(u.email) = lower(split_part(a.author, ' ', 1))
    WHERE a.page = $1 ORDER BY a.at DESC, a.id DESC LIMIT $2`, [pageKey(page), limit]);
}

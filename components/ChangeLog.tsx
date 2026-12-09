'use client';

import { useEffect, useState } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

interface Row { at: string; author: string; detail: string }

/** "Change history" at the bottom of each admin page: what was changed on this page, by whom, newest first. */
export default function ChangeLog() {
  const pathname = usePathname();
  const t = useSearchParams().get('t'); // set after each successful save, so the list refreshes
  const [rows, setRows] = useState<Row[] | null>(null);
  const [all, setAll] = useState(false);

  useEffect(() => {
    let live = true;
    const load = () => fetch('/api/activity?page=' + encodeURIComponent(pathname)).then(r => r.ok ? r.json() : { rows: [] })
      .then(b => { if (live) setRows(b.rows || []); }).catch(() => {});
    load();
    // Changes that don't reload the page (admins, rooms) tell us with this event.
    window.addEventListener('activity-changed', load);
    return () => { live = false; window.removeEventListener('activity-changed', load); };
  }, [pathname, t]);

  if (!rows) return null;
  const shown = all ? rows : rows.slice(0, 8);
  return (
    <details className="change-log">
      <summary><strong>Change history</strong> <span className="muted small">{rows.length ? `${rows.length === 50 ? 'latest 50' : rows.length} change${rows.length === 1 ? '' : 's'} on this page` : 'nothing changed on this page yet'}</span></summary>
      {rows.length > 0 && (
        <ul>
          {shown.map((r, i) => (
            <li key={i}>
              <span className="when" suppressHydrationWarning>{new Date(r.at).toLocaleString('en-SG', { timeZone: 'Asia/Singapore', day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}</span>
              <span className="who" title={r.author}>{(r.author.includes('@') && !r.author.includes(' ') ? r.author.split('@')[0] : r.author) || 'system'}</span>
              <span className="what">{r.detail}</span>
            </li>
          ))}
        </ul>
      )}
      {rows.length > 8 && <button type="button" className="link small" onClick={() => setAll(a => !a)}>{all ? 'Show fewer' : `Show all ${rows.length}`}</button>}
    </details>
  );
}

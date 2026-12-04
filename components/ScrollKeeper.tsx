'use client';

import { useEffect } from 'react';
import { useSearchParams } from 'next/navigation';

/**
 * Keeps your place on a page when a change reloads it (saving a row, changing a status, adding a
 * comment, opening Edit): the page and its scrolling table come back exactly where they were,
 * instead of jumping to the top or to the row.
 */
export default function ScrollKeeper({ id, inner }: { id: string; inner?: string }) {
  const params = useSearchParams();
  const key = 'keep-scroll:' + id;

  useEffect(() => {
    const save = () => {
      const box = inner ? document.querySelector(inner) : null;
      try {
        sessionStorage.setItem(key, JSON.stringify({ y: window.scrollY, x: box?.scrollLeft ?? 0, iy: box?.scrollTop ?? 0, at: Date.now() }));
      } catch { /* private mode: just don't keep the place */ }
    };
    const onClick = (e: MouseEvent) => {
      const a = (e.target as HTMLElement).closest('a');
      // Links that stay on this page (Edit, Cancel, Comments, filters) keep the place too.
      if (a && a.origin === location.origin && a.pathname === location.pathname) save();
    };
    document.addEventListener('submit', save, true);
    document.addEventListener('click', onClick, true);
    return () => { document.removeEventListener('submit', save, true); document.removeEventListener('click', onClick, true); };
  }, [key, inner]);

  useEffect(() => {
    let saved: { y: number; x: number; iy: number; at: number } | null = null;
    try { saved = JSON.parse(sessionStorage.getItem(key) || 'null'); sessionStorage.removeItem(key); } catch { /* ignore */ }
    if (!saved || Date.now() - saved.at > 15000) return;
    const restore = () => {
      window.scrollTo(0, saved!.y);
      const box = inner ? document.querySelector(inner) : null;
      if (box) { box.scrollTop = saved!.iy; box.scrollLeft = saved!.x; }
    };
    // After the browser's own jump to #row, and once more after layout settles.
    restore();
    const r = requestAnimationFrame(restore);
    const t = setTimeout(restore, 120);
    return () => { cancelAnimationFrame(r); clearTimeout(t); };
  }, [params, key, inner]);

  return null;
}

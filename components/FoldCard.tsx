'use client';

import { useEffect, useRef, useState } from 'react';

/**
 * A full-width card whose body opens and closes from its title. Closed cards are remembered in this
 * browser; a card linked to by #id always opens.
 */
export default function FoldCard({ id, title, aside, children }: { id: string; title: React.ReactNode; aside?: React.ReactNode; children: React.ReactNode }) {
  const [open, setOpen] = useState(true);
  const ref = useRef<HTMLDetailsElement>(null);
  const key = 'fold:' + id;
  useEffect(() => {
    const shut = localStorage.getItem(key) === '0' && location.hash !== '#' + id;
    if (shut) setOpen(false);
  }, [id, key]);
  return (
    <details ref={ref} id={id} className="card fold-card" open={open}
      onToggle={e => { const o = (e.currentTarget as HTMLDetailsElement).open; setOpen(o); localStorage.setItem(key, o ? '1' : '0'); }}>
      <summary><span className="fold-caret" aria-hidden="true" /><h2>{title}</h2>{aside && <span className="fold-aside">{aside}</span>}</summary>
      <div className="fold-body">{children}</div>
    </details>
  );
}

'use client';

import { useState } from 'react';

/** A read-only text box with a Copy button. */
export default function CopyField({ value, label }: { value: string; label: string }) {
  const [done, setDone] = useState(false);
  return (
    <div className="copy-field">
      <input readOnly value={value} aria-label={label} onFocus={e => e.currentTarget.select()} />
      <button type="button" className="primary" onClick={async () => {
        try { await navigator.clipboard.writeText(value); } catch { /* the box is selectable as a fallback */ }
        setDone(true); setTimeout(() => setDone(false), 1800);
      }}>{done ? 'Copied' : 'Copy link'}</button>
    </div>
  );
}

'use client';

import { useRef } from 'react';

/**
 * The stream status dropdown: submits as soon as it changes. Choosing Cancelled first asks why
 * (the reason is kept with the stream); pressing Cancel on that prompt leaves the status as it was.
 */
export default function StatusSelect({ value, label }: { value: string; label: string }) {
  const reason = useRef<HTMLInputElement>(null);
  return (
    <>
      <input type="hidden" name="reason" ref={reason} />
      <select name="status" defaultValue={value} className={'status-select ' + value} aria-label={label}
        onChange={e => {
          const sel = e.currentTarget;
          if (sel.value === 'cancelled') {
            const why = window.prompt('Why is this stream cancelled? (optional, shown in the schedule and history)\n\nThe host’s calendar invite will be cancelled.', '');
            if (why === null) { sel.value = value; return; }
            if (reason.current) reason.current.value = why.trim();
          }
          sel.form?.requestSubmit();
        }}>
        <option value="tentative">Tentative</option>
        <option value="confirmed">{'✓'} Confirmed</option>
        <option value="cancelled">{'✕'} Cancelled</option>
      </select>
    </>
  );
}

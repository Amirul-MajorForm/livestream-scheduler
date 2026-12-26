'use client';

import { useEffect } from 'react';
import { usePathname, useSearchParams } from 'next/navigation';

/** Keeps the current Host payments address (month and filters) so "Back to Host payments" returns to it. */
export default function RememberPaymentsUrl() {
  const path = usePathname(), q = useSearchParams();
  useEffect(() => {
    const p = new URLSearchParams(q.toString()); p.delete('ok'); p.delete('bad');
    sessionStorage.setItem('payments-return', path + (p.toString() ? '?' + p : ''));
  }, [path, q]);
  return null;
}

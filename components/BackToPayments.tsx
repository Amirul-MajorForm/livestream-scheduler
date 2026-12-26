'use client';

import { useEffect, useState } from 'react';
import Link from 'next/link';

/** On the Sales tab after following a stream from Host payments: back to exactly where you were. */
export default function BackToPayments() {
  const [href, setHref] = useState('/admin/payments');
  useEffect(() => { const u = sessionStorage.getItem('payments-return'); if (u && u.startsWith('/admin/payments')) setHref(u); }, []);
  return <Link href={href} className="back-link">&larr; Back to Host payments</Link>;
}

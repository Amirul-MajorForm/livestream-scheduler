'use client';

import { useRouter, usePathname } from 'next/navigation';

/**
 * A filter bar that applies the moment a filter changes (no Apply button). Empty filters are left
 * out of the address so links stay short; the page keeps its scroll position.
 */
export default function FilterForm({ children, className }: { children: React.ReactNode; className?: string }) {
  const router = useRouter();
  const path = usePathname();
  const go = (form: HTMLFormElement) => {
    const q = new URLSearchParams();
    new FormData(form).forEach((v, k) => { if (String(v)) q.set(k, String(v)); });
    const s = q.toString();
    router.replace(s ? `${path}?${s}` : path, { scroll: false });
  };
  return (
    <form className={className} onChange={e => go(e.currentTarget)} onSubmit={e => { e.preventDefault(); go(e.currentTarget); }}>
      {children}
    </form>
  );
}

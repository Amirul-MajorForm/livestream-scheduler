import Link from 'next/link';
import Flash from '@/components/Flash';
import AvailabilityUpdates from '@/components/AvailabilityUpdates';
import UpcomingStreams from '@/components/UpcomingStreams';
import TypedGreeting from '@/components/TypedGreeting';
import { requireAdmin } from '@/lib/auth';

/** Admin home: what's streaming today and over the next two days, plus anything that needs a look. */
export default async function AdminHome({ searchParams }: { searchParams: Promise<{ ok?: string; bad?: string }> }) {
  const sp = await searchParams;
  const user = await requireAdmin();
  return (
    <>
      <div className="page-head">
        <div>
          <TypedGreeting data-tour="title" text={`Hi ${(user.name || '').split(' ')[0] || 'there'}!`} />
          <p className="muted" style={{ margin: 0 }}>Here&rsquo;s what&rsquo;s streaming today and over the next two days.</p>
        </div>
        <Link href="/admin/months" className="btn">Plan months &rarr;</Link>
      </div>
      <Flash sp={sp} />
      <AvailabilityUpdates returnTo="/admin" />
      <UpcomingStreams />
    </>
  );
}

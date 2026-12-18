import Link from 'next/link';

/** Small speech-bubble button that opens a stream's comments, with the count when there are any. */
export default function CommentLink({ href, count, className = '' }: { href: string; count: number; className?: string }) {
  return (
    <Link href={href} scroll={false} className={'cmt-btn ' + (count ? 'has ' : '') + className}
      title={count ? `${count} comment${count === 1 ? '' : 's'}: open` : 'Add a comment'} aria-label={count ? `${count} comments` : 'Add a comment'}>
      <svg width="12" height="12" viewBox="0 0 16 16" aria-hidden="true"><path d="M2 3.5A1.5 1.5 0 0 1 3.5 2h9A1.5 1.5 0 0 1 14 3.5v6a1.5 1.5 0 0 1-1.5 1.5H7l-3 3v-3h-.5A1.5 1.5 0 0 1 2 9.5z" fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" /></svg>
      {count > 0 && <span>{count}</span>}
    </Link>
  );
}

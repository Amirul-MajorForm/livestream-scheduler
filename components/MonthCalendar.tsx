import Link from 'next/link';
import { formatTime, fmtRange } from '@/lib/format';
import type { Issue } from '@/lib/issues';
import type { BrandColor } from '@/lib/colors';
import PlatformTag from './PlatformTag';
import CommentLink from './CommentLink';

export interface CalStream {
  id: number;
  date: string;
  start_min: number;
  end_min: number;
  host_name: string;
  brand: string;
  period: string;
  sale?: string;
  status?: string;
  platform: string;
  room: string;
}

const DOW = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun'];

/**
 * Month view (Monday first). Each stream shows time, brand, platform and host.
 * Hovering a stream shows its full details and any warnings (via the global TooltipLayer).
 */
export default function MonthCalendar({ year, month, streams, saleDays, showHost = true, issues, hrefFor, colors, extraTip, commentHref, commentCount }: {
  /** Adds a comment button to each stream (opens its comments). */
  commentHref?: (id: number) => string;
  commentCount?: Record<number, number>;
  year: number;
  month: number; // 0-based
  streams: CalStream[];
  saleDays: Record<number, string>;
  showHost?: boolean;
  issues?: Map<number, Issue[]>;
  hrefFor?: (id: number) => string;
  /** Colour each stream by brand (host view). */
  colors?: Record<string, BrandColor>;
  /** Extra lines for a stream's hover card, by stream id (e.g. the host's earnings). */
  extraTip?: Record<number, string>;
}) {
  const days = new Date(year, month + 1, 0).getDate();
  const firstDow = (new Date(Date.UTC(year, month, 1)).getUTCDay() + 6) % 7; // Monday = 0
  const cells: (number | null)[] = [...Array(firstDow).fill(null), ...Array.from({ length: days }, (_, i) => i + 1)];
  while (cells.length % 7) cells.push(null);
  const byDay = new Map<number, CalStream[]>();
  streams.forEach(s => {
    const d = Number(s.date.slice(8, 10));
    byDay.set(d, [...(byDay.get(d) || []), s]);
  });
  byDay.forEach(list => list.sort((a, b) => a.start_min - b.start_min || a.brand.localeCompare(b.brand)));

  return (
    <div className="cal-wrap">
      <div className="cal">
        {DOW.map(d => <div key={d} className="cal-dow">{d}</div>)}
        {cells.map((d, i) => (
          <div key={i} className={'cal-day' + (d == null ? ' empty' : '') + (d && saleDays[d] ? ' mega' : '') + (i % 7 >= 5 ? ' weekend' : '')}>
            {d != null && (
              <>
                <div className="cal-num">
                  <span>{d}</span>
                  {saleDays[d] && <span className="cal-sale">{saleDays[d]}</span>}
                </div>
                {(byDay.get(d) || []).map(s => {
                  const list = issues?.get(s.id) || [];
                  const cls = 'cal-item' + (s.period === 'MEGA' ? ' mega' : '') + (s.status === 'confirmed' ? ' confirmed' : s.status === 'cancelled' ? ' cancelled' : '') +
                    (list.length ? (list.some(x => x.severity === 'bad') ? ' bad' : ' flag') : '');
                  const tip = [
                    fmtRange(s.start_min, s.end_min) + ' ' + s.brand + ':',
                    [s.platform, s.host_name || 'No host', s.room || 'No room', s.period + (s.period === 'MEGA' && s.sale ? ' ' + s.sale : ''), s.status === 'confirmed' ? 'Confirmed' : s.status === 'cancelled' ? 'Cancelled' : 'Tentative'].join(' · '),
                    ...list.map(x => '\n' + x.tag + ': ' + x.detail),
                    ...(extraTip?.[s.id] ? ['', extraTip[s.id]] : []),
                  ].join('\n');
                  const body = (
                    <>
                      {s.status === 'confirmed' && <span className="ck" title="Confirmed">{'\u2713'} </span>}
                      <span className="t">{fmtRange(s.start_min, s.end_min)} <span className="dur">{Math.round((s.end_min - s.start_min) / 6) / 10}h</span></span> <strong>{s.brand}</strong>{' '}
                      {s.period === 'MEGA' && colors?.[s.brand] && <span className="mg">MEGA</span>}{' '}
                      <PlatformTag platform={s.platform} short />
                      {showHost && <div className={s.host_name ? 'h' : 'h nohost'}>{s.host_name || 'No host'}</div>}
                      {!showHost && s.room && <div className="h">{s.room}</div>}
                      {list.length > 0 && <div className="warns">{list.map(x => x.tag === 'Room clash' && s.room ? `Room clash (${s.room})` : x.tag).join(' · ')}</div>}
                    </>
                  );
                  const c = colors?.[s.brand];
                  // The brand's colour always shows; warnings add an amber/red outline instead of replacing it.
                  const style = c ? { background: c.bg, borderLeftColor: c.edge } : undefined;
                  const item = hrefFor
                    ? <Link key={s.id} href={hrefFor(s.id)} className={cls + (c ? ' branded' : '')} data-tip={tip} style={style}>{body}</Link>
                    : <div key={s.id} className={cls + (c ? ' branded' : '')} data-tip={tip} tabIndex={0} style={style}>{body}</div>;
                  if (!commentHref) return item;
                  return (
                    <div key={s.id} id={'s' + s.id} className="cal-wrap">
                      {item}
                      <CommentLink href={commentHref(s.id)} count={commentCount?.[s.id] || 0} className="cal-cmt" />
                    </div>
                  );
                })}
              </>
            )}
          </div>
        ))}
      </div>
    </div>
  );
}

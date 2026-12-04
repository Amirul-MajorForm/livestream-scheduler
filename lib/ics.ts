/** Builds an iCalendar (.ics) feed. Pure, so it can be tested without a database. */

export interface IcsEvent {
  uid: string;
  date: string;        // YYYY-MM-DD, local (Singapore) date
  start_min: number;   // minutes from local midnight
  end_min: number;     // may run past 1440 (past midnight)
  summary: string;
  description?: string;
  location?: string;
  url?: string;
}

/** Singapore has no daylight saving: local = UTC + 8 all year. */
const OFFSET_MIN = 8 * 60;

const utc = (date: string, min: number) => {
  const [y, m, d] = date.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d, 0, min - OFFSET_MIN)).toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
};

/** Escapes text per RFC 5545 (backslash, semicolon, comma, newline). */
export const icsText = (s: string) => String(s ?? '').replace(/\\/g, '\\\\').replace(/;/g, '\;').replace(/,/g, '\\,').replace(/\r?\n/g, '\\n');

/** Folds a content line at 75 octets (continuation lines start with a space), without splitting a UTF-8 character. */
export function fold(line: string) {
  const out: string[] = [];
  let cur = '', bytes = 0;
  for (const ch of line) {
    const b = Buffer.byteLength(ch);
    if (bytes + b > (out.length ? 74 : 75)) { out.push(cur); cur = ''; bytes = 0; }
    cur += ch; bytes += b;
  }
  out.push(cur);
  return out.join('\r\n ');
}

export function buildIcs(name: string, events: IcsEvent[], now = new Date()) {
  const stamp = now.toISOString().replace(/[-:]/g, '').replace(/\.\d{3}/, '');
  const lines = [
    'BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//MajorForm//Livestream scheduler//EN', 'CALSCALE:GREGORIAN', 'METHOD:PUBLISH',
    `X-WR-CALNAME:${icsText(name)}`, 'X-WR-TIMEZONE:Asia/Singapore',
    // Ask calendar apps to check hourly (Google decides its own interval regardless).
    'REFRESH-INTERVAL;VALUE=DURATION:PT1H', 'X-PUBLISHED-TTL:PT1H',
  ];
  for (const e of events) {
    lines.push('BEGIN:VEVENT', `UID:${e.uid}`, `DTSTAMP:${stamp}`,
      `DTSTART:${utc(e.date, e.start_min)}`, `DTEND:${utc(e.date, e.end_min)}`,
      `SUMMARY:${icsText(e.summary)}`);
    if (e.description) lines.push(`DESCRIPTION:${icsText(e.description)}`);
    if (e.location) lines.push(`LOCATION:${icsText(e.location)}`);
    if (e.url) lines.push(`URL:${e.url}`);
    lines.push('STATUS:CONFIRMED', 'TRANSP:OPAQUE', 'END:VEVENT');
  }
  lines.push('END:VCALENDAR');
  return lines.map(fold).join('\r\n') + '\r\n';
}

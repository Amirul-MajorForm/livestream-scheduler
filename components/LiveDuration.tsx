'use client';

import { useEffect, useRef, useState } from 'react';

const parse = (v: string) => {
  const m = v.trim().match(/^(\d{1,2}):(\d{2})$/);
  return m ? Number(m[1]) * 60 + Number(m[2]) : null;
};
const fmt = (min: number) => (min % 30 === 0 ? `${min / 60}h` : `${Math.floor(min / 60)}h ${min % 60}m`);

/** Shows the stream's length from the Start and End fields of the form it sits in, updating as you type. */
export default function LiveDuration() {
  const ref = useRef<HTMLSpanElement>(null);
  const [text, setText] = useState('');
  useEffect(() => {
    const form = ref.current?.closest('form');
    if (!form) return;
    const update = () => {
      const s = parse((form.elements.namedItem('start') as HTMLInputElement | null)?.value || '');
      let e = parse((form.elements.namedItem('end') as HTMLInputElement | null)?.value || '');
      if (s == null || e == null) { setText(''); return; }
      if (e === 0) e = 1440; // 00:00 = midnight
      setText(e > s ? fmt(e - s) : 'End is before start');
    };
    update();
    form.addEventListener('input', update);
    return () => form.removeEventListener('input', update);
  }, []);
  return <span ref={ref} className={'live-dur' + (text.startsWith('End') ? ' bad' : '')}>{text && <>Duration <strong>{text}</strong></>}</span>;
}

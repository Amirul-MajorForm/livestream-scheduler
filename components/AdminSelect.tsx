'use client';

/**
 * The Admin cell on the schedule: a pill-coloured dropdown of the team that saves as soon as it
 * changes. "Someone else…" asks for a new name.
 */
export default function AdminSelect({ value, names, color, label }: { value: string; names: string[]; color?: string; label: string }) {
  const list = [...new Set([value, ...names].filter(Boolean))];
  return (
    <>
      <input type="hidden" name="admin" defaultValue={value} />
      <select className={'admin-select' + (value ? '' : ' empty')} defaultValue={value} aria-label={label}
        style={color ? ({ '--bc': color } as React.CSSProperties) : undefined}
        onChange={e => {
          const sel = e.currentTarget, form = sel.form!, hidden = form.elements.namedItem('admin') as HTMLInputElement;
          let v = sel.value;
          if (v === '__new') {
            v = (window.prompt('Name of the admin for this stream') || '').trim();
            if (!v) { sel.value = value; return; }
          }
          hidden.value = v;
          form.requestSubmit();
        }}>
        <option value="">No admin</option>
        {list.map(n => <option key={n} value={n}>{n}</option>)}
        <option value="__new">Someone else…</option>
      </select>
    </>
  );
}

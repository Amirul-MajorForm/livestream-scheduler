/**
 * The message after an action. `toast` floats it at the bottom of the screen instead of the top of
 * the page, for pages that keep your scroll position after a change (so you'd never see it up top).
 */
export default function Flash({ sp, toast }: { sp: { ok?: string; bad?: string; t?: string }; toast?: boolean }) {
  const cls = toast ? ' toast' : '';
  if (sp.bad) return <div key={'b' + sp.bad} className={'notice bad' + cls} role="alert">{sp.bad}</div>;
  if (sp.ok) return <div key={'o' + (sp.t || sp.ok)} className={'notice ok' + cls} role="status">{sp.ok}</div>;
  return null;
}

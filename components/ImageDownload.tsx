'use client';

import { useState } from 'react';

/**
 * Turns the element with `targetId` into a PNG (at 2x for sharp text) and either downloads it or
 * copies it to the clipboard, ready to paste into WhatsApp, email or Slack.
 */
export default function ImageDownload({ targetId, fileName }: { targetId: string; fileName: string }) {
  const [busy, setBusy] = useState<'' | 'save' | 'copy'>('');
  const [msg, setMsg] = useState('');

  const render = async () => {
    const node = document.getElementById(targetId);
    if (!node) throw new Error('Nothing to capture');
    const { toBlob, getFontEmbedCSS } = await import('html-to-image');
    await document.fonts?.ready;
    // The picture copies each element's measured size, so the text must be drawn in the same font it was
    // measured in. If the web fonts can't be embedded (blocked or offline), lay the card out in the
    // system font for the capture instead of letting the text spill out of its boxes.
    let fontEmbedCSS = '';
    try {
      fontEmbedCSS = await Promise.race([getFontEmbedCSS(node), new Promise<string>(r => setTimeout(() => r(''), 4000))]);
    } catch { /* fall back below */ }
    const plain = !/url\(data:/.test(fontEmbedCSS);
    if (plain) { node.classList.add('cv-plainfont'); await new Promise(r => requestAnimationFrame(() => requestAnimationFrame(r))); }
    try {
      const blob = await toBlob(node, { pixelRatio: 2, backgroundColor: '#ffffff', cacheBust: true, ...(plain ? { skipFonts: true } : { fontEmbedCSS }) });
      if (!blob) throw new Error('Could not draw the image');
      return blob;
    } finally {
      if (plain) node.classList.remove('cv-plainfont');
    }
  };

  const save = async () => {
    setBusy('save'); setMsg('');
    try {
      const url = URL.createObjectURL(await render());
      const a = document.createElement('a');
      a.href = url; a.download = fileName;
      document.body.appendChild(a); a.click(); a.remove();
      setTimeout(() => URL.revokeObjectURL(url), 2000);
      setMsg('Downloaded');
    } catch (e) {
      setMsg('Could not make the image: ' + (e as Error).message);
    } finally { setBusy(''); }
  };

  const copy = async () => {
    setBusy('copy'); setMsg('');
    try {
      // Safari wants the ClipboardItem created synchronously with a promise inside.
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': render() })]);
      setMsg('Copied. Paste it into a chat or email.');
    } catch (e) {
      setMsg('Copy is not available in this browser. Use Download instead.');
    } finally { setBusy(''); }
  };

  return (
    <span className="img-dl">
      <button type="button" className="primary" onClick={save} disabled={!!busy}>{busy === 'save' ? 'Making image…' : 'Download PNG'}</button>
      <button type="button" onClick={copy} disabled={!!busy}>{busy === 'copy' ? 'Copying…' : 'Copy image'}</button>
      {msg && <span className="muted small">{msg}</span>}
    </span>
  );
}

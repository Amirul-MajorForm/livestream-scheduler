/**
 * A phone or laptop as a small pill, with the part people go by in bold:
 * "Phone 4" in "Phone 4 iPhone 14 Blue", and "Neo" / "Air" / "Chromebook" / "Citrus" for laptops.
 */
export function deviceParts(name: string): [string, string, string] {
  const n = name.trim();
  const ph = n.match(/^(phone\s*\d+)(.*)$/i);
  if (ph) return ['', ph[1], ph[2]];
  // Laptops: the first word that isn't just "Macbook"/"Laptop".
  const m = n.match(/^((?:(?:macbook|laptop)\s+)*)(\S+)(.*)$/i);
  if (m && !/^(macbook|laptop)$/i.test(m[2])) return [m[1], m[2], m[3]];
  return ['', n, ''];
}

export default function DevicePill({ name, kind, missing }: { name: string; kind: 'phone' | 'laptop'; missing?: boolean }) {
  if (missing) return <span className={'dev-pill missing ' + kind}>{kind === 'phone' ? 'No phone' : 'No laptop'}</span>;
  const [pre, key, post] = deviceParts(name);
  return <span className={'dev-pill ' + kind} title={name}>{pre}<strong>{key}</strong>{post}</span>;
}

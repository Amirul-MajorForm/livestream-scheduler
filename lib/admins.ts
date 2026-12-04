/** A stream's admins are stored as one comma-separated string ("Amirul, Daphne"). */
export const splitAdmins = (s: string | null | undefined) =>
  [...new Set(String(s ?? '').split(/\s*(?:,|\/|&|\+|\band\b)\s*/i).map(x => x.trim()).filter(x => x && !/^[-–—]+$/.test(x)))];
export const joinAdmins = (names: string[]) => splitAdmins(names.join(',')).join(', ');

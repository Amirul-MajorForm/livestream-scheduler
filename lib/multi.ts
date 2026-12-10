/** Separator for several picks in one filter value (names may contain commas). Used on server and client. */
export const MULTI_SEP = '|';
export const splitMulti = (v: string | undefined | null) => (v ? String(v).split(MULTI_SEP).map(x => x.trim()).filter(Boolean) : []);

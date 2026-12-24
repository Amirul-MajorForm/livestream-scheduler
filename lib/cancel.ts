/** Who cancelled a stream. '' = not recorded (cancelled before this was asked). */
export const CANCELLED_BY = [
  { value: 'host', label: 'Host' },
  { value: 'brand', label: 'Brand / client' },
  { value: 'majorform', label: 'MajorForm' },
  { value: 'other', label: 'Other' },
] as const;
export type CancelledBy = typeof CANCELLED_BY[number]['value'] | '';
export const cancelledByLabel = (v: string) => CANCELLED_BY.find(c => c.value === v)?.label ?? 'Not recorded';
export const cleanCancelledBy = (v: unknown): CancelledBy => (CANCELLED_BY.some(c => c.value === v) ? v as CancelledBy : '');

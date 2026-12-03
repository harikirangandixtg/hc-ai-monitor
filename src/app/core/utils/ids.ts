/** Idempotency-Key for resend and other non-repeatable POSTs (§9.2). One key per user confirmation. */
export function newIdempotencyKey(): string {
  return typeof crypto !== 'undefined' && 'randomUUID' in crypto
    ? crypto.randomUUID()
    : 'xxxxxxxx-xxxx-4xxx-yxxx-xxxxxxxxxxxx'.replace(/[xy]/g, c => {
        const r = (Math.random() * 16) | 0;
        return (c === 'x' ? r : (r & 0x3) | 0x8).toString(16);
      });
}

export function newCorrelationId(): string {
  return `CORR-UI-${newIdempotencyKey().slice(0, 8).toUpperCase()}`;
}

/** Formats seconds as m:ss for the cooldown countdown. */
export function mmss(seconds: number): string {
  const s = Math.max(0, Math.floor(seconds));
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}

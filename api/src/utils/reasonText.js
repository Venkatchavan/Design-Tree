// 19 Dec 2026: late / extra-hours reasons must be real words, not "." or "!!".
export const REASON_MESSAGE = 'Enter the reason in words — punctuation or symbols alone are not accepted.';

export function isMeaningfulReason(s) {
  return (String(s ?? '').match(/\p{L}/gu) ?? []).length >= 3;
}

// 19 Dec 2026: keep the original "reason is required" text when nothing was typed.
export function reasonMessage(s, emptyMessage) {
  return String(s ?? '').trim() ? REASON_MESSAGE : emptyMessage;
}

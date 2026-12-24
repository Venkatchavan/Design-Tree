// Section 7.5: actual expense when settled, otherwise the booking amount.
export const settled = (t) => t.actual !== null && t.actual !== undefined && t.actual !== '';
export const travelAmount = (t) => (t.excluded ? 0 : Number(settled(t) ? t.actual : t.booking) || 0);

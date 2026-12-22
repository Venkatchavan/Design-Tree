const isSet = (v) => v != null && v !== '';
export const fmtArea = (n) => (isSet(n) ? `${Number(n).toLocaleString('en-IN')} sq.ft` : '—');
export const hasArea = (d) => ['workOrderQuotedArea', 'initialArea', 'revisedArea', 'areaFinal'].some((k) => isSet(d?.[k])) || (d?.areaRevisions ?? []).length > 0;

// 21 Dec 2026: variance = latest area (revised, else initial) minus the work order area.
export function areaVarianceText(d = {}) {
  const latest = isSet(d.revisedArea) ? d.revisedArea : d.initialArea;
  if (!isSet(latest) || !isSet(d.workOrderQuotedArea)) return '—';
  const base = Number(d.workOrderQuotedArea);
  const diff = Number(latest) - base;
  const sign = diff < 0 ? '−' : '+';
  return `${sign}${Math.abs(diff).toLocaleString('en-IN')} sq.ft${base > 0 ? ` (${sign}${Math.abs((diff / base) * 100).toFixed(1)}%)` : ''}`;
}

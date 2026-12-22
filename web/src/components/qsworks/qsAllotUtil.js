// 22 Dec 2026: wording for the answer of PUT /items/allot.
export function bulkText({ updated = 0, skipped = 0, warnings = [] } = {}) {
  return [
    `${updated} work${updated === 1 ? '' : 's'} updated`,
    skipped ? `, ${skipped} skipped (approved or N.A.)` : '',
    warnings.length ? ` · ${warnings.join(' ')}` : '',
  ].join('');
}
